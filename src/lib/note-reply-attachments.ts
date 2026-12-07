import { escapeHtml } from "@/lib/note-reply";
import { isNotePicture, NOTE_FILE_MAX_BYTES, storeNoteFile } from "@/lib/note-images";

// Files that came with an emailed reply (src/lib/note-reply-inbound.ts):
// pictures (attached or pasted into the email) show in the note, other files
// become download links. Tiny pictures (signature logos, tracking pixels) and
// anything over 15 MB are skipped. Best effort: a file that can't be fetched
// or stored is left out and the reply is still added.

export const MIN_PICTURE_BYTES = 10_000;
const MAX_FILES = 10;

type Attachment = {
  id: string;
  filename?: string | null;
  size: number;
  content_type: string;
  download_url: string;
};

export type ReplyFiles = { html: string; lines: string[] };

export async function replyAttachments(emailId: string, folder: "notes" | "accounting-notes"): Promise<ReplyFiles> {
  const out: ReplyFiles = { html: "", lines: [] };
  const res = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}/attachments`, {
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY ?? ""}` },
  });
  if (!res.ok) {
    console.warn(`[note-reply] ${emailId}: couldn't list attachments (HTTP ${res.status})`);
    return out;
  }
  const list = ((await res.json()) as { data?: Attachment[] }).data ?? [];
  const keep = list
    .filter((a) => a.size <= NOTE_FILE_MAX_BYTES)
    .filter((a) => !(isNotePicture(a.content_type) && a.size < MIN_PICTURE_BYTES))
    .filter((a) => /^https:\/\//i.test(a.download_url))
    .slice(0, MAX_FILES);

  for (const a of keep) {
    const name = (a.filename || "attachment").slice(0, 200);
    try {
      const r = await fetch(a.download_url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > NOTE_FILE_MAX_BYTES) continue;
      const stored = await storeNoteFile(buf, a.content_type, name, folder);
      if (!stored) continue;
      if (stored.picture) {
        out.html += `<p><img src="${escapeHtml(stored.url)}" alt="${escapeHtml(name)}"></p>`;
        out.lines.push("[picture]");
      } else {
        out.html += `<p><a href="${escapeHtml(stored.url)}">${escapeHtml(name)}</a></p>`;
        out.lines.push(`Attachment: ${name}`);
      }
    } catch (err) {
      console.warn(`[note-reply] ${emailId}: skipped attachment ${a.id}:`, err instanceof Error ? err.message : err);
    }
  }
  return out;
}
