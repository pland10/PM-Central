import { NextRequest, NextResponse } from "next/server";
import { isFeatureEnabled } from "@/config/features";
import { getCurrentUser } from "@/lib/auth/supabase-server";
import { listAccountingStaff } from "@/lib/staff";
import { sendEmail } from "@/lib/email";
import { normalizeNoteBody, resolveRecipients, knownStaffEmails } from "@/lib/work-order-notes";
import { transactionNoteEmail } from "@/lib/transaction-notes";
import {
  addTransactionNote,
  deleteTransactionNote,
  listTransactionNotes,
  markTransactionNoteEmailed,
  transactionForNote,
  transactionNoteAuthor,
  updateTransactionNote,
} from "@/lib/transaction-notes-db";
import { apiGuard, getAccess } from "@/lib/access/access";
import { readNoteBody } from "@/lib/rich-text";
import { noteReplyTo } from "@/lib/note-reply-send";

// Notes on a bank/card transaction (Accounting → Bank Transactions → Notes),
// like the work-order notes. Accounting users only.
//   GET    ?txn=<transaction id>              → notes (newest first) + who can be emailed
//   POST   { transactionId, body, emailTo? }  → save; email only if emailTo is given
//                                               (one address or a list), and only to
//                                               people with Accounting access
//   (POST/PATCH may send `bodyHtml` instead of `body` for a rich-text note.)
//   PATCH  { id, body }                       → edit a note (author or an admin)
//   DELETE ?id=<id>                           → delete a note (author or an admin)
export const dynamic = "force-dynamic";

type SessionUser = { email?: string | null; role?: string | null; name?: string | null };
const canModify = async (user: SessionUser | null, authorEmail: string) =>
  !user || // Basic-Auth operator (no Supabase user) is the admin
  (await getAccess()).can("actions.delete", "edit") ||
  (!!user.email && !!authorEmail && user.email.toLowerCase() === authorEmail.toLowerCase());

// null = allowed; otherwise the response to send (404 hides the module).
async function gate(): Promise<{ user: SessionUser | null; deny?: NextResponse }> {
  if (!isFeatureEnabled("accounting")) return { user: null, deny: NextResponse.json({ error: "Not found." }, { status: 404 }) };
  const user = await getCurrentUser();
  if (!(await getAccess()).can("accounting")) return { user, deny: NextResponse.json({ error: "Not found." }, { status: 404 }) };
  return { user };
}

export async function GET(req: NextRequest) {
  const noAccess = await apiGuard(["accounting", "view"]);
  if (noAccess) return noAccess;
  const { user, deny } = await gate();
  if (deny) return deny;
  const txn = req.nextUrl.searchParams.get("txn") ?? "";
  if (!txn) return NextResponse.json({ error: "Missing transaction." }, { status: 400 });
  try {
    const [notes, staff] = await Promise.all([listTransactionNotes(txn), listAccountingStaff()]);
    return NextResponse.json({
      notes,
      staff,
      assigneeEmail: "",
      me: user?.email ?? "",
      canModerate: (await getAccess()).can("actions.delete", "edit"),
    });
  } catch (e) {
    console.error("[txn-notes] list failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Could not load notes." }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const noAccess = await apiGuard(["accounting", "edit"]);
  if (noAccess) return noAccess;
  const { user, deny } = await gate();
  if (deny) return deny;
  const b = await req.json().catch(() => null);
  const id = Number(b?.id);
  const { body, html } = readNoteBody(b, normalizeNoteBody);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Missing note." }, { status: 400 });
  if (!body) return NextResponse.json({ error: "Write a note first." }, { status: 400 });
  try {
    const author = await transactionNoteAuthor(id);
    if (author === null) return NextResponse.json({ error: "Note not found." }, { status: 404 });
    if (!(await canModify(user, author))) return NextResponse.json({ error: "You can only edit your own notes." }, { status: 403 });
    const note = await updateTransactionNote(id, body, html);
    if (!note) return NextResponse.json({ error: "Note not found." }, { status: 404 });
    return NextResponse.json({ note });
  } catch (e) {
    console.error("[txn-notes] edit failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Could not save the edit." }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const noAccess = await apiGuard(["accounting", "edit"]);
  if (noAccess) return noAccess;
  const { user, deny } = await gate();
  if (deny) return deny;
  const id = Number(req.nextUrl.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Missing note." }, { status: 400 });
  try {
    const author = await transactionNoteAuthor(id);
    if (author === null) return NextResponse.json({ ok: true }); // already gone
    if (!(await canModify(user, author))) return NextResponse.json({ error: "You can only delete your own notes." }, { status: 403 });
    await deleteTransactionNote(id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[txn-notes] delete failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Could not delete the note." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const noAccess = await apiGuard(["accounting", "edit"]);
  if (noAccess) return noAccess;
  const { user, deny } = await gate();
  if (deny) return deny;
  const b = await req.json().catch(() => null);
  const transactionId = typeof b?.transactionId === "string" ? b.transactionId : "";
  const { body, html } = readNoteBody(b, normalizeNoteBody);
  if (!transactionId || !body) return NextResponse.json({ error: "Write a note first." }, { status: 400 });

  // Only people with Accounting access — never an arbitrary address. Recipients
  // are whoever's ticked in "Email to" plus anyone @mentioned in the note.
  const wantsEmail = b?.emailTo !== undefined && b?.emailTo !== null;
  const hasMentions = Array.isArray(b?.mentions) && b.mentions.length > 0;
  const staff = wantsEmail || hasMentions ? await listAccountingStaff() : [];
  const picked = resolveRecipients(b?.emailTo, staff);
  if ("error" in picked) {
    return NextResponse.json({ error: "Pick people with Accounting access to email." }, { status: 400 });
  }
  const recipients = [...new Set([...picked.emails, ...knownStaffEmails(b?.mentions, staff)])];

  try {
    const txn = await transactionForNote(transactionId);
    if (!txn) return NextResponse.json({ error: "Transaction not found." }, { status: 404 });
    const author = user?.name || user?.email || "PM Central";
    const note = await addTransactionNote({ transactionId, body, bodyHtml: html, authorEmail: user?.email ?? "", authorName: author });
    if (recipients.length === 0) return NextResponse.json({ note, emailed: false }, { status: 201 });

    const context = { ...txn, appUrl: `${req.nextUrl.origin}/accounting` };
    // Replies go into this thread when reply-by-email is set up (src/lib/note-reply-send.ts).
    const replyTo = await noteReplyTo({ kind: "txn", thread: { transactionId }, context, participants: [user?.email ?? "", ...recipients] });
    const mail = transactionNoteEmail({ ...context, author, body, bodyHtml: html, replyToApp: !!replyTo });
    const sent = await sendEmail({ to: recipients, ...mail, replyTo: replyTo ?? user?.email ?? undefined });
    if (!sent.ok) return NextResponse.json({ note, emailed: false, emailError: sent.error }, { status: 201 });
    const emailedTo = recipients.join(", ");
    await markTransactionNoteEmailed(note.id, emailedTo);
    return NextResponse.json({ note: { ...note, emailedTo }, emailed: true }, { status: 201 });
  } catch (e) {
    console.error("[txn-notes] save failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Could not save the note." }, { status: 500 });
  }
}
