import { sendEmail } from "@/lib/email";
import { transactionNoteEmail } from "@/lib/transaction-notes";
import { addTransactionNote, markTransactionNoteEmailed, transactionForNote } from "@/lib/transaction-notes-db";
import type { WorkOrderNote as Note } from "@/lib/work-order-notes";
import { DEPOSIT_LABEL, depositNote } from "@/lib/rent-deposit";
import { claimRentNotice, getRentDepositRecipients } from "@/lib/rent-deposit-db";

const money = (n: number) =>
  `$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// The Rent deposit notice (see ./rent-deposit.ts): the first time a transaction
// is categorized Rent (or Owner Contribution) and has a property, add "Rent was
// deposited for …" ("Owner contribution was deposited for …") to its notes thread and email it to the people in Admin → Rent deposit email.
// Returns the note it added (null when there was nothing to do). The note stays
// even if the email fails; nobody set up = note only.
export async function sendRentNotice(
  transactionId: string,
  origin: string,
  user: { email?: string | null } | null
): Promise<Note | null> {
  const kind = await claimRentNotice(transactionId);
  if (!kind) return null;
  const txn = await transactionForNote(transactionId);
  if (!txn) return null;

  const property = txn.property || "the property";
  const body = depositNote(kind, { property, amount: txn.amount, date: txn.date });
  const author = "PM Central";
  const note = await addTransactionNote({ transactionId, body, authorEmail: "", authorName: author });

  const recipients = await getRentDepositRecipients();
  if (recipients.length === 0) return note;

  const mail = transactionNoteEmail({ ...txn, author, body, appUrl: `${origin}/accounting` });
  const sent = await sendEmail({
    to: recipients,
    subject: `${DEPOSIT_LABEL[kind]} deposited · ${property} · ${money(txn.amount)}`,
    html: mail.html,
    replyTo: user?.email ?? undefined,
  });
  if (!sent.ok) {
    console.warn(`[rent-notice] email failed for ${transactionId}: ${sent.error}`);
    return note;
  }
  const emailedTo = recipients.join(", ");
  await markTransactionNoteEmailed(note.id, emailedTo);
  return { ...note, emailedTo };
}
