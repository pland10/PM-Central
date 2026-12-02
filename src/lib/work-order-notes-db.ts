import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { WorkOrderNote } from "@/lib/work-order-notes";
import { sanitizeNoteHtml } from "@/lib/rich-text";

// Storage for work-order notes (prisma/sql/work_order_notes.sql). Keyed by the
// LeadSimple process id (work_orders.source_id, WorkOrderRow.id). Not in
// schema.prisma; created on first use.

const DDL = [
  `CREATE TABLE IF NOT EXISTS work_order_notes (
     id           SERIAL PRIMARY KEY,
     wo_id        TEXT NOT NULL,
     wo_number    TEXT,
     body         TEXT NOT NULL,
     author_email TEXT,
     author_name  TEXT,
     emailed_to   TEXT,
     emailed_at   TIMESTAMPTZ,
     created_at   TIMESTAMPTZ DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS work_order_notes_wo_idx ON work_order_notes (wo_id, created_at DESC)`,
  // Added after the table shipped — self-heals existing prod rows on first use.
  `ALTER TABLE work_order_notes ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ`,
  // Rich-text notes (sanitized HTML); `body` keeps a plain-text copy.
  `ALTER TABLE work_order_notes ADD COLUMN IF NOT EXISTS body_html TEXT`,
];

let table: Promise<void> | null = null;
export function ensureNotesTable(): Promise<void> {
  if (!table) {
    table = (async () => {
      for (const stmt of DDL) await prisma.$executeRawUnsafe(stmt);
    })().catch((e) => {
      table = null; // let a later call retry
      throw e;
    });
  }
  return table;
}

type RawNote = {
  id: number;
  body: string;
  body_html?: string | null;
  author_name: string | null;
  author_email: string | null;
  created_at: Date | null;
  edited_at: Date | null;
  emailed_to: string | null;
};
const toNote = (r: RawNote): WorkOrderNote => ({
  id: Number(r.id),
  body: r.body,
  // Cleaned again on the way out, in case a row was written some other way.
  bodyHtml: r.body_html ? sanitizeNoteHtml(r.body_html) : null,
  authorName: r.author_name ?? "",
  authorEmail: r.author_email ?? "",
  createdAt: r.created_at ? new Date(r.created_at).toISOString() : "",
  editedAt: r.edited_at ? new Date(r.edited_at).toISOString() : null,
  emailedTo: r.emailed_to ?? null,
});

export async function listNotes(woId: string): Promise<WorkOrderNote[]> {
  await ensureNotesTable();
  const rows = await prisma.$queryRaw<RawNote[]>(Prisma.sql`
    SELECT id, body, body_html, author_name, author_email, created_at, edited_at, emailed_to
    FROM work_order_notes WHERE wo_id = ${woId}
    ORDER BY created_at DESC`);
  return rows.map(toNote);
}

// The author's email for one note, for authorizing an edit/delete (null if the
// note is gone).
export async function noteAuthor(id: number): Promise<string | null> {
  await ensureNotesTable();
  const rows = await prisma.$queryRaw<{ author_email: string | null }[]>(Prisma.sql`
    SELECT author_email FROM work_order_notes WHERE id = ${id}`);
  return rows.length ? (rows[0].author_email ?? "") : null;
}

// Edit a note's body (authorization is the caller's job). Returns the updated
// note, or null if it no longer exists.
export async function updateNote(id: number, body: string, bodyHtml: string | null = null): Promise<WorkOrderNote | null> {
  await ensureNotesTable();
  const rows = await prisma.$queryRaw<RawNote[]>(Prisma.sql`
    UPDATE work_order_notes SET body = ${body}, body_html = ${bodyHtml}, edited_at = now()
    WHERE id = ${id}
    RETURNING id, body, body_html, author_name, author_email, created_at, edited_at, emailed_to`);
  return rows.length ? toNote(rows[0]) : null;
}

export async function deleteNote(id: number): Promise<boolean> {
  await ensureNotesTable();
  const n = await prisma.$executeRaw(Prisma.sql`DELETE FROM work_order_notes WHERE id = ${id}`);
  return n > 0;
}

export async function addNote(n: {
  woId: string;
  woNumber: string;
  body: string;
  bodyHtml?: string | null;
  authorEmail: string;
  authorName: string;
}): Promise<WorkOrderNote> {
  await ensureNotesTable();
  const [row] = await prisma.$queryRaw<{ id: number; created_at: Date }[]>(Prisma.sql`
    INSERT INTO work_order_notes (wo_id, wo_number, body, author_email, author_name, body_html)
    VALUES (${n.woId}, ${n.woNumber}, ${n.body}, ${n.authorEmail}, ${n.authorName}, ${n.bodyHtml ?? null})
    RETURNING id, created_at`);
  return {
    id: Number(row.id),
    body: n.body,
    bodyHtml: n.bodyHtml ?? null,
    authorName: n.authorName,
    authorEmail: n.authorEmail,
    createdAt: new Date(row.created_at).toISOString(),
    editedAt: null,
    emailedTo: null,
  };
}

export async function markEmailed(id: number, to: string): Promise<void> {
  await prisma.$executeRaw(Prisma.sql`UPDATE work_order_notes SET emailed_to = ${to}, emailed_at = now() WHERE id = ${id}`);
}

export type NoteSummary = { count: number; latest: string; latestAt: string; latestBy: string };

// Per work order: how many notes and the newest one — for the list's Notes
// column. Empty if the table isn't there yet.
export async function noteSummaries(): Promise<Record<string, NoteSummary>> {
  try {
    await ensureNotesTable();
    const rows = await prisma.$queryRaw<
      { wo_id: string; body: string; author_name: string | null; created_at: Date; n: number }[]
    >(Prisma.sql`
      SELECT DISTINCT ON (wo_id) wo_id, body, author_name, created_at,
             COUNT(*) OVER (PARTITION BY wo_id)::int AS n
      FROM work_order_notes
      ORDER BY wo_id, created_at DESC`);
    return Object.fromEntries(
      rows.map((r) => [
        r.wo_id,
        { count: Number(r.n), latest: r.body, latestAt: new Date(r.created_at).toISOString(), latestBy: r.author_name ?? "" },
      ])
    );
  } catch {
    return {};
  }
}
