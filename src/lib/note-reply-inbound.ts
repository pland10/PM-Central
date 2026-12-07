import { sendEmail } from "@/lib/email";
import { normalizeNoteBody } from "@/lib/work-order-notes";
import { htmlToPlain, sanitizeNoteHtml } from "@/lib/rich-text";
import { authSummary, emailAddress, senderVerified, extractReply, replyAddress, replyToHtml, replyToken } from "@/lib/note-reply";
import { claimInbound, getReplyThread, releaseInbound, setInboundOutcome } from "@/lib/note-reply-db";
import { noteReplyDomain } from "@/lib/note-reply-send";
import { REPLY_KINDS } from "@/lib/note-reply-kinds";
import { emailsWithAccess } from "@/lib/access/who-can";
import { replyAttachments, type ReplyFiles } from "@/lib/note-reply-attachments";

export const REPLY_TOKEN_DAYS = 90;

// Incoming side of reply-by-email: a reply Resend received (webhook
// email.received → /api/webhooks/resend-inbound). If it's to one of our
// reply+<token> addresses and from someone who can use that notes panel, the
// new text (quoted history and signature removed) is added to the thread as
// them and emailed to the others on it, with the same reply address so the
// conversation can keep going by email.
//
// Returns the HTTP status for the webhook: 200 when handled or deliberately
// ignored (Resend shouldn't retry), 500 when it should try again.

export type ReceivedEmailEvent = {
  email_id: string;
  from: string;
  to?: string[];
  cc?: string[];
  received_for?: string[];
};

type ReceivedEmail = {
  text: string | null;
  html: string | null;
  headers: Record<string, string> | null;
  attachments?: { id: string }[] | null;
};

async function fetchReceived(id: string): Promise<ReceivedEmail> {
  const res = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(id)}`, {
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY ?? ""}` },
  });
  if (!res.ok) throw new Error(`Resend GET /emails/receiving → HTTP ${res.status}`);
  return (await res.json()) as ReceivedEmail;
}

// An HTML-only reply, minus the quoted earlier email (Gmail's gmail_quote,
// Outlook's reply header, any blockquote), as plain text.
function htmlReply(html: string): string {
  const h = html.slice(0, 200_000);
  const cut = h.search(/<div[^>]{0,500}(gmail_quote|divRplyFwdMsg|appendonsend)|<blockquote/i);
  return htmlToPlain(cut >= 0 ? h.slice(0, cut) : h);
}

const reSubject = (s: string) => (/^re:/i.test(s) ? s : `Re: ${s}`);

export async function handleInboundEmail(e: ReceivedEmailEvent): Promise<{ status: number; outcome: string }> {
  const domain = noteReplyDomain();
  if (!domain) return { status: 200, outcome: "off" };
  const token = replyToken([...(e.received_for ?? []), ...(e.to ?? []), ...(e.cc ?? [])], domain);
  if (!token) return { status: 200, outcome: "not-ours" };
  const thread = await getReplyThread(token);
  if (!thread || !REPLY_KINDS[thread.kind]) return { status: 200, outcome: "unknown-thread" };
  const age = Date.now() - new Date(thread.createdAt ?? 0).getTime();
  if (!(age < REPLY_TOKEN_DAYS * 86_400_000)) return { status: 200, outcome: "expired" };

  const from = emailAddress(e.from);
  if (!(await claimInbound(e.email_id, token, from))) return { status: 200, outcome: "duplicate" };
  const done = async (outcome: string) => {
    await setInboundOutcome(e.email_id, outcome);
    console.log(`[note-reply] ${e.email_id} from ${from}: ${outcome}`);
    return { status: 200, outcome };
  };

  let added = false;
  try {
    const kind = REPLY_KINDS[thread.kind];
    // Only someone on this thread who can still add notes there.
    if (!thread.participants.includes(from)) return await done("rejected: sender isn't on this thread");
    const staff = await kind.staff();
    const me = staff.find((s) => s.email.toLowerCase() === from);
    if (!me) return await done("rejected: sender can't use these notes");
    const editors = await emailsWithAccess(kind.area, "edit"); // null = Access enforcement off
    if (editors && !editors.has(from)) return await done("rejected: sender can't add notes there");

    const email = await fetchReceived(e.email_id);
    if (!senderVerified(email.headers, from)) {
      console.warn(`[note-reply] ${e.email_id}: auth results: ${authSummary(email.headers)}`);
      return await done("rejected: sender not verified (DKIM/DMARC/SPF)");
    }

    // Gmail/Outlook leave "[image: x.jpg]" where a picture was; the picture
    // itself comes from the attachments.
    const text = normalizeNoteBody(
      extractReply(email.text ?? htmlReply(email.html ?? ""), me.name)
        .split("\n")
        .filter((l) => !/^\s*\[(image|picture|cid)[^\]]*\]\s*$/i.test(l))
        .join("\n"),
    );
    const files: ReplyFiles = email.attachments?.length
      ? await replyAttachments(e.email_id, kind.folder).catch((err) => {
          console.warn(`[note-reply] ${e.email_id}: attachments skipped:`, err instanceof Error ? err.message : err);
          return { html: "", lines: [] };
        })
      : { html: "", lines: [] };
    const body = [text, ...files.lines].filter(Boolean).join("\n");
    if (!body) return await done("ignored: no new text");
    const bodyHtml = sanitizeNoteHtml((text ? replyToHtml(text) : "") + files.html);
    const author = me.name || me.email;
    const note = await kind.add(thread.thread, { body, bodyHtml, authorEmail: me.email, authorName: author });
    added = true;

    // From here on the note is saved: never ask Resend to retry (it would add
    // it again). Email it to the others on the thread who still have access.
    try {
      const allowed = new Set(staff.map((s) => s.email.toLowerCase()));
      const to = thread.participants.filter((p) => p !== from && allowed.has(p));
      if (to.length) {
        const mail = kind.mail(thread.context, { author, body, bodyHtml });
        const sent = await sendEmail({ to, subject: reSubject(mail.subject), html: mail.html, replyTo: replyAddress(token, domain) });
        if (sent.ok) await kind.markEmailed(note.id, to.join(", "));
        else console.warn(`[note-reply] note ${note.id} added but the follow-up email failed: ${sent.error}`);
      }
      return await done(`added note ${note.id}${to.length ? `, emailed ${to.join(", ")}` : ""}`);
    } catch (err) {
      console.error(`[note-reply] note ${note.id} added; follow-up failed:`, err instanceof Error ? err.message : err);
      return { status: 200, outcome: `added note ${note.id}` };
    }
  } catch (err) {
    console.error(`[note-reply] ${e.email_id} failed:`, err instanceof Error ? err.message : err);
    if (added) return { status: 200, outcome: "added" };
    try {
      await releaseInbound(e.email_id);
    } catch {
      /* best effort */
    }
    return { status: 500, outcome: "error" };
  }
}
