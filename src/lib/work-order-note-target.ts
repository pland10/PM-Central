import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { pendingNumber, resolveWorkOrderId } from "@/lib/created-work-orders";

// The work order a note belongs to, with what its email shows (number, title,
// property, LeadSimple link). Shared by the notes API and the note re-send tool.

export type WoRow = {
  wo_number: string | null;
  title: string | null;
  name: string | null;
  property_address: string | null;
  link: string | null;
  assignee_name: string | null;
};

async function workOrder(id: string): Promise<WoRow | null> {
  const rows = await prisma.$queryRaw<WoRow[]>(Prisma.sql`
    SELECT wo_number, title, name, property_address, link, assignee_name
    FROM work_orders WHERE source_id = ${id}`);
  return rows[0] ?? null;
}

// The id notes are kept under, plus the work order's details. A just-created
// work order ("pmc:<number>") uses its stand-in until LeadSimple has it, then
// the LeadSimple row (src/lib/created-work-orders.ts).
export async function resolveWorkOrder(id: string): Promise<{ id: string; wo: WoRow } | null> {
  if (pendingNumber(id) === null) {
    const wo = await workOrder(id);
    return wo ? { id, wo } : null;
  }
  const target = await resolveWorkOrderId(prisma, id);
  if (!target) return null;
  if (target !== id) {
    const wo = await workOrder(target);
    return wo ? { id: target, wo } : null;
  }
  const [c] = await prisma.$queryRaw<{ wo_number: string; description: string | null; property_label: string | null }[]>(
    Prisma.sql`SELECT wo_number, description, property_label FROM pm_created_work_orders WHERE wo_number = ${pendingNumber(id)}`
  );
  if (!c) return null;
  const title = (c.description ?? "").split("\n")[0].trim() || "Work order";
  return {
    id,
    wo: { wo_number: c.wo_number, title, name: null, property_address: c.property_label, link: null, assignee_name: null },
  };
}

