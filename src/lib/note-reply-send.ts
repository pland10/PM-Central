import { newReplyToken, replyAddress } from "@/lib/note-reply";
import { saveReplyThread, type ReplyKind } from "@/lib/note-reply-db";

// Outgoing side of reply-by-email: the Reply-To for a note email. On only when
// NOTE_REPLY_DOMAIN (the Resend receiving domain, e.g. reply.pmilighthouse.app)
// and RESEND_WEBHOOK_SECRET are set; otherwise (or if saving fails) null, and
// the caller keeps replying to the author like before.

export function noteReplyDomain(): string | null {
  const d = (process.env.NOTE_REPLY_DOMAIN ?? "").trim().toLowerCase();
  return d && process.env.RESEND_WEBHOOK_SECRET ? d : null;
}

export async function noteReplyTo(t: {
  kind: ReplyKind;
  thread: Record<string, string>;
  context: Record<string, unknown>;
  participants: string[];
}): Promise<string | null> {
  const domain = noteReplyDomain();
  if (!domain) return null;
  try {
    const token = newReplyToken();
    const participants = [...new Set(t.participants.map((e) => e.trim().toLowerCase()).filter(Boolean))];
    await saveReplyThread({ token, kind: t.kind, thread: t.thread, context: t.context, participants });
    return replyAddress(token, domain);
  } catch (e) {
    console.error("[note-reply] couldn't save the reply thread:", e instanceof Error ? e.message : e);
    return null;
  }
}
