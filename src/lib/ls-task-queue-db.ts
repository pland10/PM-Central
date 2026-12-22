import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

// Monday meeting "+ LS task" → waiting list. LeadSimple's API can't create
// manual tasks (support ticket LS-2612-1EXRJ, Dec 2026), so the button saves
// the task here and it's created in LeadSimple from the browser (Claude in
// Chrome, logged in as the user) via Meetings → LS tasks, then marked done.
// App-owned table, created on first use (prisma/sql/ls_task_queue.sql).

const DDL = [
  `CREATE TABLE IF NOT EXISTS ls_task_queue (
     id               SERIAL PRIMARY KEY,
     property_id      TEXT NOT NULL,
     property_label   TEXT NOT NULL,
     property_address TEXT NOT NULL DEFAULT '',
     what             TEXT NOT NULL,
     assignee_id      TEXT NOT NULL,
     assignee_name    TEXT NOT NULL,
     due_date         DATE NOT NULL,
     priority         TEXT NOT NULL,
     meeting_date     DATE,
     created_by       TEXT,
     created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
     done_at          TIMESTAMPTZ,
     done_by          TEXT
   )`,
  `CREATE INDEX IF NOT EXISTS ls_task_queue_open_idx ON ls_task_queue (done_at, created_at)`,
  // Which LeadSimple deal to put it on: owner | tenant | none (Dec 2026).
  `ALTER TABLE ls_task_queue ADD COLUMN IF NOT EXISTS link_to TEXT NOT NULL DEFAULT 'owner'`,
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

export type QueuedTask = {
  id: number;
  propertyId: string;
  propertyLabel: string;
  propertyAddress: string;
  what: string;
  assigneeId: string;
  assigneeName: string;
  dueDate: string; // YYYY-MM-DD
  priority: string; // P1 | P2 | P3
  linkTo: string; // owner | tenant | none
  meetingDate: string | null;
  createdBy: string;
  createdAt: string;
  doneAt: string | null;
  doneBy: string | null;
};

type Row = {
  id: number;
  property_id: string;
  property_label: string;
  property_address: string;
  what: string;
  assignee_id: string;
  assignee_name: string;
  due_date: string;
  priority: string;
  link_to: string;
  meeting_date: string | null;
  created_by: string | null;
  created_at: Date;
  done_at: Date | null;
  done_by: string | null;
};

const COLS = Prisma.sql`id, property_id, property_label, property_address, what, assignee_id, assignee_name,
  to_char(due_date, 'YYYY-MM-DD') AS due_date, priority, link_to, to_char(meeting_date, 'YYYY-MM-DD') AS meeting_date,
  created_by, created_at, done_at, done_by`;

const toTask = (r: Row): QueuedTask => ({
  id: Number(r.id),
  propertyId: r.property_id,
  propertyLabel: r.property_label,
  propertyAddress: r.property_address,
  what: r.what,
  assigneeId: r.assignee_id,
  assigneeName: r.assignee_name,
  dueDate: r.due_date,
  priority: r.priority,
  linkTo: r.link_to ?? "owner",
  meetingDate: r.meeting_date,
  createdBy: r.created_by ?? "",
  createdAt: new Date(r.created_at).toISOString(),
  doneAt: r.done_at ? new Date(r.done_at).toISOString() : null,
  doneBy: r.done_by,
});

export async function enqueueLsTask(t: Omit<QueuedTask, "id" | "createdAt" | "doneAt" | "doneBy">): Promise<QueuedTask> {
  await ensure();
  const rows = await prisma.$queryRaw<Row[]>(Prisma.sql`
    INSERT INTO ls_task_queue (property_id, property_label, property_address, what, assignee_id, assignee_name, due_date, priority, link_to, meeting_date, created_by)
    VALUES (${t.propertyId}, ${t.propertyLabel}, ${t.propertyAddress}, ${t.what}, ${t.assigneeId}, ${t.assigneeName},
            ${t.dueDate}::date, ${t.priority}, ${t.linkTo}, ${t.meetingDate}::date, ${t.createdBy})
    RETURNING ${COLS}`);
  return toTask(rows[0]);
}

// A task still waiting for the same house and person with the same text
// (case and extra spaces ignored) — so the meeting can't queue it twice.
export const normalizeTaskText = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
export async function findWaitingDuplicate(propertyId: string, assigneeId: string, what: string): Promise<QueuedTask | null> {
  await ensure();
  const rows = await prisma.$queryRaw<Row[]>(Prisma.sql`
    SELECT ${COLS} FROM ls_task_queue
    WHERE done_at IS NULL AND property_id = ${propertyId} AND assignee_id = ${assigneeId}
      AND lower(regexp_replace(btrim(what), '[[:space:]]+', ' ', 'g')) = ${normalizeTaskText(what)}
    ORDER BY created_at LIMIT 1`);
  return rows[0] ? toTask(rows[0]) : null;
}

// Waiting tasks (oldest first) and the ones done in the last 14 days (newest first).
export async function listLsTasks(): Promise<{ pending: QueuedTask[]; done: QueuedTask[] }> {
  await ensure();
  const rows = await prisma.$queryRaw<Row[]>(Prisma.sql`
    SELECT ${COLS} FROM ls_task_queue
    WHERE done_at IS NULL OR done_at > now() - interval '14 days'
    ORDER BY created_at, id`);
  const all = rows.map(toTask);
  return { pending: all.filter((t) => !t.doneAt), done: all.filter((t) => t.doneAt).reverse() };
}

// How many tasks each house still has waiting (not yet added in LeadSimple),
// for the "+ LS task" button on the Monday meeting.
export async function pendingLsTaskCounts(): Promise<Record<string, number>> {
  await ensure();
  const rows = await prisma.$queryRaw<Array<{ property_id: string; n: number }>>(Prisma.sql`
    SELECT property_id, count(*)::int AS n FROM ls_task_queue WHERE done_at IS NULL GROUP BY property_id`);
  return Object.fromEntries(rows.map((r) => [r.property_id, Number(r.n)]));
}

export async function setLsTaskDone(id: number, done: boolean, by: string): Promise<QueuedTask | null> {
  await ensure();
  const rows = done
    ? await prisma.$queryRaw<Row[]>(Prisma.sql`
        UPDATE ls_task_queue SET done_at = COALESCE(done_at, now()), done_by = COALESCE(done_by, ${by})
        WHERE id = ${id} RETURNING ${COLS}`)
    : await prisma.$queryRaw<Row[]>(Prisma.sql`
        UPDATE ls_task_queue SET done_at = NULL, done_by = NULL WHERE id = ${id} RETURNING ${COLS}`);
  return rows[0] ? toTask(rows[0]) : null;
}

// Change a waiting task (not one already done — that's in LeadSimple). Null if
// it's gone or already done.
export async function updateLsTask(
  id: number,
  t: Pick<QueuedTask, "what" | "assigneeId" | "assigneeName" | "dueDate" | "priority" | "linkTo">
): Promise<QueuedTask | null> {
  await ensure();
  const rows = await prisma.$queryRaw<Row[]>(Prisma.sql`
    UPDATE ls_task_queue
    SET what = ${t.what}, assignee_id = ${t.assigneeId}, assignee_name = ${t.assigneeName},
        due_date = ${t.dueDate}::date, priority = ${t.priority}, link_to = ${t.linkTo}
    WHERE id = ${id} AND done_at IS NULL
    RETURNING ${COLS}`);
  return rows[0] ? toTask(rows[0]) : null;
}

export async function deleteLsTask(id: number): Promise<void> {
  await ensure();
  await prisma.$executeRaw(Prisma.sql`DELETE FROM ls_task_queue WHERE id = ${id}`);
}
