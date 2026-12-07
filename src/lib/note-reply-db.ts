import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

// Storage for reply-by-email (./note-reply.ts). App-owned, created on first use
// (prisma/sql/note_reply.sql):
//   note_reply_threads — one row per note email sent: which thread a reply goes
//     to (kind + thread), what the follow-up email needs (context), and who is
//     on it (participants).
//   note_reply_inbox — each received email once (Resend may deliver twice).

export type ReplyKind = "wo" | "txn" | "draw";
export type ReplyThread = {
  token: string;
  kind: ReplyKind;
  thread: Record<string, string>;
  context: Record<string, unknown>;
  participants: string[];
  createdAt?: string;
};

const DDL = [
  `CREATE TABLE IF NOT EXISTS note_reply_threads (
     token        TEXT PRIMARY KEY,
     kind         TEXT NOT NULL,
     thread       JSONB NOT NULL,
     context      JSONB NOT NULL,
     participants TEXT[] NOT NULL DEFAULT '{}',
     created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `CREATE TABLE IF NOT EXISTS note_reply_inbox (
     email_id    TEXT PRIMARY KEY,
     token       TEXT,
     from_email  TEXT,
     outcome     TEXT,
     received_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
];

let ready: Promise<void> | null = null;
function ensure(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      for (const sql of DDL) await prisma.$executeRawUnsafe(sql);
    })().catch((e) => {
      ready = null;
      throw e;
    });
  }
  return ready;
}

export async function saveReplyThread(t: ReplyThread): Promise<void> {
  await ensure();
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO note_reply_threads (token, kind, thread, context, participants)
    VALUES (${t.token}, ${t.kind}, ${JSON.stringify(t.thread)}::jsonb, ${JSON.stringify(t.context)}::jsonb, ${t.participants})`);
}

export async function getReplyThread(token: string): Promise<ReplyThread | null> {
  await ensure();
  const rows = await prisma.$queryRaw<
    {
      token: string;
      kind: ReplyKind;
      thread: Record<string, string>;
      context: Record<string, unknown>;
      participants: string[];
      created_at: Date;
    }[]
  >(Prisma.sql`SELECT token, kind, thread, context, participants, created_at FROM note_reply_threads WHERE token = ${token}`);
  const r = rows[0];
  return r ? { ...r, createdAt: new Date(r.created_at).toISOString() } : null;
}

// First time this email is seen? (false = already handled, skip it)
export async function claimInbound(emailId: string, token: string, from: string): Promise<boolean> {
  await ensure();
  // A replay of an email that was turned away (nothing was added) is checked
  // again — e.g. after a rule fix. So is one whose handling never finished
  // (no outcome after 5 minutes: the function was killed, e.g. a timeout), so
  // Resend's retry isn't skipped as a duplicate. Anything else seen before is
  // a duplicate.
  const n = await prisma.$executeRaw(Prisma.sql`
    INSERT INTO note_reply_inbox (email_id, token, from_email) VALUES (${emailId}, ${token}, ${from})
    ON CONFLICT (email_id) DO UPDATE SET outcome = NULL, received_at = now()
      WHERE note_reply_inbox.outcome LIKE 'rejected%'
         OR (note_reply_inbox.outcome IS NULL AND note_reply_inbox.received_at < now() - interval '5 minutes')`);
  return n > 0;
}

export async function setInboundOutcome(emailId: string, outcome: string): Promise<void> {
  await prisma.$executeRaw(Prisma.sql`UPDATE note_reply_inbox SET outcome = ${outcome} WHERE email_id = ${emailId}`);
}

// Let a failed email be retried (Resend redelivers on a non-2xx).
export async function releaseInbound(emailId: string): Promise<void> {
  await prisma.$executeRaw(Prisma.sql`DELETE FROM note_reply_inbox WHERE email_id = ${emailId}`);
}
