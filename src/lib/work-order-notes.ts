// Notes on a work order, written in PM-Central (Work Orders list → Notes). They
// stay in this app — internal coordination, not the job's record in Rentvine —
// and nobody is emailed unless the writer clicks "Add note & email" and picks a
// recipient. Pure helpers here; storage is work-order-notes-db.ts.

import { noteEmailBody } from "@/lib/rich-text";

export type WorkOrderNote = {
  id: number;
  body: string;
  // Rich-text version (Maintenance), already sanitized on the server; null for
  // plain-text notes.
  bodyHtml?: string | null;
  authorName: string;
  authorEmail: string;
  createdAt: string;
  editedAt: string | null;
  emailedTo: string | null;
};

export type StaffMember = { name: string; email: string };

const BODY_MAX = 4000;

export function normalizeNoteBody(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const b = input.trim().slice(0, BODY_MAX);
  return b || null;
}

const nameKey = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

// The work order's assignee (a LeadSimple user name) → their PM-Central email.
// Who a note's email goes to. `raw` is the request's emailTo: one address or a
// list (the notes panel sends a list). Every address must be on `staff` (never
// an arbitrary address); any stranger rejects the whole request. Deduped,
// case-insensitive, returned in the staff list's spelling. Capped at 20.
export const MAX_NOTE_RECIPIENTS = 20;
export function resolveRecipients(
  raw: unknown,
  staff: StaffMember[]
): { emails: string[] } | { error: "invalid" | "unknown" } {
  if (raw === undefined || raw === null) return { emails: [] };
  const list = typeof raw === "string" ? [raw] : raw;
  if (!Array.isArray(list) || list.length > MAX_NOTE_RECIPIENTS || !list.every((x) => typeof x === "string")) {
    return { error: "invalid" };
  }
  const byEmail = new Map(staff.map((s) => [s.email.toLowerCase(), s.email]));
  const emails: string[] = [];
  for (const x of list as string[]) {
    const key = x.trim().toLowerCase();
    if (!key) continue;
    const match = byEmail.get(key);
    if (!match) return { error: "unknown" };
    if (!emails.includes(match)) emails.push(match);
  }
  return { emails };
}

// Lenient resolver for @mentions: keep the ones that match a PM-Central user,
// quietly drop anything else (a stray token should never fail the note save),
// capped like the recipient list. Returns real staff emails, deduped.
export function knownStaffEmails(raw: unknown, staff: StaffMember[]): string[] {
  if (!Array.isArray(raw)) return [];
  const byEmail = new Map(staff.map((s) => [s.email.toLowerCase(), s.email]));
  const out: string[] = [];
  for (const x of raw) {
    if (typeof x !== "string") continue;
    const match = byEmail.get(x.trim().toLowerCase());
    if (match && !out.includes(match)) out.push(match);
    if (out.length >= MAX_NOTE_RECIPIENTS) break;
  }
  return out;
}

export function matchStaffEmail(assignee: string, staff: StaffMember[]): string {
  const key = nameKey(assignee);
  if (!key) return "";
  return staff.find((s) => nameKey(s.name) === key)?.email ?? "";
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function noteEmail(n: {
  number: string;
  issue: string;
  property: string;
  author: string;
  body: string;
  bodyHtml?: string | null; // sanitized (src/lib/rich-text.ts)
  appUrl: string;
  replyToApp?: boolean; // replies go into the notes (src/lib/note-reply.ts), not to the author
  leadSimpleUrl?: string;
}): { subject: string; html: string } {
  const subject = `Note on WO #${n.number} — ${n.issue}`;
  const links = [
    `<a href="${esc(n.appUrl)}">Open Work Orders in PM-Central</a>`,
    n.leadSimpleUrl ? `<a href="${esc(n.leadSimpleUrl)}">Open in LeadSimple</a>` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const html = `
<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:14px;color:#1e293b">
  <p style="margin:0 0 4px"><strong>${esc(n.author)}</strong> left a note on <strong>WO #${esc(n.number)}</strong> — ${esc(n.issue)}</p>
  <p style="margin:0 0 12px;color:#64748b">${esc(n.property)}</p>
  <div style="border-left:3px solid #FF6F00;padding:8px 12px;background:#f8fafc;white-space:normal">${noteEmailBody(n.body, n.bodyHtml)}</div>
  <p style="margin:12px 0 0;font-size:13px">${links}</p>
  <p style="margin:8px 0 0;font-size:12px;color:#94a3b8">${n.replyToApp ? "Reply to this email to add your answer to the notes in PM Central." : `Reply to this email to answer ${esc(n.author)} directly.`}</p>
</div>`.trim();
  return { subject, html };
}
