import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/lib/email";
import { noteReplyTo } from "@/lib/note-reply-send";
import { REPLY_KINDS } from "@/lib/note-reply-kinds";
import type { ReplyKind } from "@/lib/note-reply-db";
import { resolveWorkOrder } from "@/lib/work-order-note-target";
import { transactionForNote } from "@/lib/transaction-notes-db";

// Admin → Resend note emails: note emails that went out before reply-by-email
// was switched on carry the author's address as Reply-To. This sends one again
// — to the person asking only — with a reply-by-email address for its thread,
// so their reply lands in the notes. The original record ("emailed to …") is
// left as it was.

export type EmailedNote = {
  kind: ReplyKind;
  id: number;
  ref: { woId?: string; woNumber?: string; transactionId?: string; portfolioId?: string; month?: string };
  body: string;
  bodyHtml: string | null;
  authorName: string;
  authorEmail: string;
  emailedTo: string | null;
  emailedAt: string;
};

export const recipientsOf = (emailedTo: string | null): string[] =>
  (emailedTo ?? "")
    .split(/[,;]/)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

export const isRecipient = (emailedTo: string | null, email: string) => recipientsOf(emailedTo).includes(email.trim().toLowerCase());

type Row = {
  id: number;
  body: string;
  body_html: string | null;
  author_name: string | null;
  author_email: string | null;
  emailed_to: string | null;
  emailed_at: Date;
  a: string | null;
  b: string | null;
};

// Every note emailed in [from, to), oldest first. A notes table that doesn't
// exist yet just contributes nothing.
export async function listEmailedNotes(fromIso: string, toIso: string): Promise<EmailedNote[]> {
  const read = async (kind: ReplyKind, table: string, a: string, b: string | null) => {
    try {
      const rows = await prisma.$queryRawUnsafe<Row[]>(
        `SELECT id, body, body_html, author_name, author_email, emailed_to, emailed_at, ${a} AS a, ${b ?? "NULL"} AS b
         FROM ${table} WHERE emailed_at >= $1::timestamptz AND emailed_at < $2::timestamptz`,
        fromIso,
        toIso
      );
      return rows.map(
        (r): EmailedNote => ({
          kind,
          id: Number(r.id),
          ref:
            kind === "wo"
              ? { woId: r.a ?? "", woNumber: r.b ?? "" }
              : kind === "txn"
                ? { transactionId: r.a ?? "" }
                : { portfolioId: r.a ?? "", month: r.b ?? "" },
          body: r.body,
          bodyHtml: r.body_html,
          authorName: r.author_name ?? "",
          authorEmail: (r.author_email ?? "").toLowerCase(),
          emailedTo: r.emailed_to,
          emailedAt: new Date(r.emailed_at).toISOString(),
        })
      );
    } catch {
      return [];
    }
  };
  const all = [
    ...(await read("wo", "work_order_notes", "wo_id", "wo_number")),
    ...(await read("txn", "transaction_notes", "transaction_id", null)),
    ...(await read("draw", "owner_draw_notes", "portfolio_id", "month")),
  ];
  return all.sort((x, y) => x.emailedAt.localeCompare(y.emailedAt));
}

export async function findEmailedNote(kind: ReplyKind, id: number, fromIso: string, toIso: string): Promise<EmailedNote | null> {
  return (await listEmailedNotes(fromIso, toIso)).find((n) => n.kind === kind && n.id === id) ?? null;
}

// The owner's name for an owner-draw note email (from a saved month), else a stand-in.
async function portfolioName(portfolioId: string): Promise<string> {
  try {
    const rows = await prisma.$queryRaw<{ name: string | null }[]>(Prisma.sql`
      SELECT snapshot->>'name' AS name FROM owner_draws
      WHERE portfolio_id = ${portfolioId} AND snapshot IS NOT NULL ORDER BY month DESC LIMIT 1`);
    if (rows[0]?.name) return rows[0].name;
  } catch {
    /* fall through */
  }
  return `Portfolio ${portfolioId}`;
}

// What the note's email shows, and the thread a reply belongs to — the same as
// the notes panel sends.
async function threadFor(n: EmailedNote, origin: string): Promise<{ thread: Record<string, string>; context: Record<string, unknown> } | null> {
  if (n.kind === "wo") {
    const found = await resolveWorkOrder(n.ref.woId ?? "");
    if (!found) return null;
    const number = found.wo.wo_number ?? n.ref.woNumber ?? "—";
    return {
      thread: { woId: found.id, woNumber: number },
      context: {
        number,
        issue: found.wo.title || found.wo.name || "Work order",
        property: found.wo.property_address ?? "",
        appUrl: `${origin}/maintenance`,
        leadSimpleUrl: found.wo.link ?? undefined,
      },
    };
  }
  if (n.kind === "txn") {
    const txn = await transactionForNote(n.ref.transactionId ?? "");
    if (!txn) return null;
    return { thread: { transactionId: n.ref.transactionId ?? "" }, context: { ...txn, appUrl: `${origin}/accounting` } };
  }
  const month = n.ref.month ?? "";
  return {
    thread: { portfolioId: n.ref.portfolioId ?? "", month },
    context: { name: await portfolioName(n.ref.portfolioId ?? ""), month, appUrl: `${origin}/accounting/owner-draws?month=${month}` },
  };
}

export async function resendNoteTo(n: EmailedNote, viewer: string, origin: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = viewer.trim().toLowerCase();
  const target = await threadFor(n, origin);
  if (!target) return { ok: false, error: "Couldn't find what this note was about." };
  const participants = [...new Set([n.authorEmail, ...recipientsOf(n.emailedTo), me].filter(Boolean))];
  const replyTo = await noteReplyTo({ kind: n.kind, thread: target.thread, context: target.context, participants });
  if (!replyTo) {
    return {
      ok: false,
      error: "Reply-by-email isn't on yet — set NOTE_REPLY_DOMAIN and RESEND_WEBHOOK_SECRET in Vercel (Production) and redeploy.",
    };
  }
  const mail = REPLY_KINDS[n.kind].mail(target.context, { author: n.authorName || n.authorEmail, body: n.body, bodyHtml: n.bodyHtml });
  const sent = await sendEmail({ to: [me], ...mail, replyTo });
  return sent.ok ? { ok: true } : { ok: false, error: sent.error };
}
