import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { listStaff } from "@/lib/staff";
import type { StaffMember } from "@/lib/work-order-notes";
import { emailsWithAccess } from "@/lib/access/who-can";
import type { Visit, VisitInput } from "@/lib/wo-visits";

// Storage for the work order calendar (see ./wo-visits.ts): one row per visit —
// a work order, the people going, and the time slot. App-owned table, created
// on first use (prisma/sql/work-order-visits.sql). Keyed by the same work order
// id as notes / techs; a just-created WO's visits move with it on adoption
// (created-work-orders.ts).

const DDL = [
  `CREATE TABLE IF NOT EXISTS work_order_visits (
     id         SERIAL PRIMARY KEY,
     wo_id      TEXT NOT NULL,
     wo_number  TEXT NOT NULL DEFAULT '',
     assignees  TEXT[] NOT NULL,
     start_at   TIMESTAMPTZ NOT NULL,
     end_at     TIMESTAMPTZ NOT NULL,
     note       TEXT NOT NULL DEFAULT '',
     created_by TEXT,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `CREATE INDEX IF NOT EXISTS work_order_visits_start_idx ON work_order_visits (start_at)`,
  `CREATE INDEX IF NOT EXISTS work_order_visits_wo_idx ON work_order_visits (wo_id)`,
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

type Row = {
  id: number;
  wo_id: string;
  wo_number: string;
  assignees: string[];
  start_at: Date;
  end_at: Date;
  note: string;
  created_by: string | null;
};

const toVisit = (r: Row): Visit => ({
  id: r.id,
  woId: r.wo_id,
  woNumber: r.wo_number,
  assignees: r.assignees ?? [],
  startAt: new Date(r.start_at).toISOString(),
  endAt: new Date(r.end_at).toISOString(),
  note: r.note,
  createdBy: r.created_by ?? "",
});

const COLS = Prisma.sql`id, wo_id, wo_number, assignees, start_at, end_at, note, created_by`;

// Visits overlapping [from, to), earliest first.
export async function listVisits(fromIso: string, toIso: string): Promise<Visit[]> {
  await ensure();
  const rows = await prisma.$queryRaw<Row[]>(Prisma.sql`
    SELECT ${COLS} FROM work_order_visits
    WHERE start_at < ${toIso}::timestamptz AND end_at > ${fromIso}::timestamptz
    ORDER BY start_at, id`);
  return rows.map(toVisit);
}

// Visits that haven't ended yet (for each work order's next visit).
export async function listUpcomingVisits(): Promise<Visit[]> {
  await ensure();
  const rows = await prisma.$queryRaw<Row[]>(Prisma.sql`
    SELECT ${COLS} FROM work_order_visits WHERE end_at > now() ORDER BY start_at, id LIMIT 5000`);
  return rows.map(toVisit);
}

export async function getVisit(id: number): Promise<Visit | null> {
  await ensure();
  const rows = await prisma.$queryRaw<Row[]>(Prisma.sql`SELECT ${COLS} FROM work_order_visits WHERE id = ${id}`);
  return rows[0] ? toVisit(rows[0]) : null;
}

export async function createVisit(v: VisitInput & { woNumber: string }, actor: string): Promise<Visit> {
  await ensure();
  const rows = await prisma.$queryRaw<Row[]>(Prisma.sql`
    INSERT INTO work_order_visits (wo_id, wo_number, assignees, start_at, end_at, note, created_by)
    VALUES (${v.woId}, ${v.woNumber}, ${v.assignees}::text[], ${v.startAt}::timestamptz, ${v.endAt}::timestamptz, ${v.note}, ${actor})
    RETURNING ${COLS}`);
  return toVisit(rows[0]);
}

export async function updateVisit(id: number, v: VisitInput & { woNumber: string }): Promise<Visit | null> {
  await ensure();
  const rows = await prisma.$queryRaw<Row[]>(Prisma.sql`
    UPDATE work_order_visits
    SET wo_id = ${v.woId}, wo_number = ${v.woNumber}, assignees = ${v.assignees}::text[],
        start_at = ${v.startAt}::timestamptz, end_at = ${v.endAt}::timestamptz, note = ${v.note}, updated_at = now()
    WHERE id = ${id}
    RETURNING ${COLS}`);
  return rows[0] ? toVisit(rows[0]) : null;
}

export async function deleteVisit(id: number): Promise<boolean> {
  await ensure();
  const n = await prisma.$executeRaw(Prisma.sql`DELETE FROM work_order_visits WHERE id = ${id}`);
  return n > 0;
}

// Who can be put on a visit: PM Central users with Maintenance access (everyone
// while Admin → Access enforcement is off).
export async function assignableStaff(): Promise<StaffMember[]> {
  const [staff, allowed] = await Promise.all([listStaff(), emailsWithAccess("maintenance").catch(() => null)]);
  return allowed ? staff.filter((s) => allowed.has(s.email.toLowerCase())) : staff;
}
