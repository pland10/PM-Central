import { requireAccess } from "@/lib/access/access";
import { etDateOf } from "@/lib/wo-visits";
import { ResendNoteEmails } from "./ResendNoteEmails";

// Admin → Resend note emails: note emails sent before reply-by-email was on
// carry the author's address as Reply-To; this sends them again — to you only —
// with a reply-by-email address (see src/lib/note-resend.ts).
export const dynamic = "force-dynamic";

export default async function ResendNotesPage() {
  await requireAccess("admin", "edit");
  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Resend note emails</h1>
        <p className="mt-1 text-sm text-slate-500">
          Note emails sent before reply-by-email was switched on go back to the author when you reply. Pick the ones you
          received and they&apos;ll be emailed to you again — just you — so that replying adds your answer to the notes
          in PM Central (and emails it to the others on that note).
        </p>
      </div>
      <ResendNoteEmails today={etDateOf(new Date().toISOString())} />
    </div>
  );
}
