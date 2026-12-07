import { listAccountingStaff, listStaff } from "@/lib/staff";
import { noteEmail, type StaffMember, type WorkOrderNote } from "@/lib/work-order-notes";
import { addNote, markEmailed } from "@/lib/work-order-notes-db";
import { transactionNoteEmail } from "@/lib/transaction-notes";
import { addTransactionNote, markTransactionNoteEmailed } from "@/lib/transaction-notes-db";
import { ownerDrawNoteEmail } from "@/lib/owner-draw-notes";
import { addOwnerDrawNote, markOwnerDrawNoteEmailed } from "@/lib/owner-draw-notes-db";
import type { ReplyKind } from "@/lib/note-reply-db";

// Per kind of notes thread: who may reply (the same people who can be emailed
// from that panel), how a reply is saved, and the follow-up email (the same
// email the panel sends, built from the context saved with the thread).

type NewNote = { body: string; bodyHtml: string | null; authorEmail: string; authorName: string };
type MailArgs = { author: string; body: string; bodyHtml: string | null };

export type ReplyKindHandler = {
  area: string; // Admin → Access area; replying needs edit, like adding a note in the app
  folder: "notes" | "accounting-notes"; // where a reply's pictures/files are stored
  staff: () => Promise<StaffMember[]>;
  add: (thread: Record<string, string>, n: NewNote) => Promise<WorkOrderNote>;
  mail: (context: Record<string, unknown>, n: MailArgs) => { subject: string; html: string };
  markEmailed: (noteId: number, to: string) => Promise<void>;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ctx = any; // saved by the route that sent the email; shape matches its builder

export const REPLY_KINDS: Record<ReplyKind, ReplyKindHandler> = {
  wo: {
    area: "maintenance",
    folder: "notes",
    staff: listStaff,
    add: (t, n) => addNote({ woId: t.woId, woNumber: t.woNumber ?? "—", ...n }),
    mail: (c: Ctx, n) => noteEmail({ ...c, ...n, replyToApp: true }),
    markEmailed,
  },
  txn: {
    area: "accounting",
    folder: "accounting-notes",
    staff: listAccountingStaff,
    add: (t, n) => addTransactionNote({ transactionId: t.transactionId, ...n }),
    mail: (c: Ctx, n) => transactionNoteEmail({ ...c, ...n, replyToApp: true }),
    markEmailed: markTransactionNoteEmailed,
  },
  draw: {
    area: "accounting",
    folder: "accounting-notes",
    staff: listAccountingStaff,
    add: (t, n) => addOwnerDrawNote({ portfolioId: t.portfolioId, month: t.month, ...n }),
    mail: (c: Ctx, n) => ownerDrawNoteEmail({ ...c, ...n, replyToApp: true }),
    markEmailed: markOwnerDrawNoteEmailed,
  },
};
