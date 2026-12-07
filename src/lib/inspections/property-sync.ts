import type { PrismaClient } from "@prisma/client";

// The inspection form's property list (pmi_inspect_properties) was copied once
// from the old inspections app, so properties added to Rentvine afterwards were
// missing (e.g. 1 Blue Sky Ct, Dec 2026). This tops it up from the synced
// Rentvine properties: any active property not in the list is added, named like
// the existing rows (street as the name, "street, city, ST, zip" as the
// address). Existing rows are never changed. A multi-unit building whose units
// are already listed ("unit-<unitId>" rows) is left alone.

type Prop = { externalId: string | null; name: string | null; street1: string; city: string; state: string; zip: string; status: string };
type InspectRow = { rv_id: string | null };
type UnitRow = { unit_id: string; property_external_id: string };
export type NewInspectProperty = { rv_id: string; name: string; address: string };

const bareId = (id: string | null | undefined) => (id ?? "").split(":").pop() ?? "";

export function missingInspectionProperties(props: Prop[], listed: InspectRow[], units: UnitRow[]): NewInspectProperty[] {
  const have = new Set(listed.map((r) => r.rv_id ?? "").filter(Boolean));
  // Buildings already covered unit by unit.
  const unitProps = new Set(units.filter((u) => have.has(`unit-${u.unit_id}`)).map((u) => bareId(u.property_external_id)));
  const out: NewInspectProperty[] = [];
  for (const p of props) {
    const id = bareId(p.externalId);
    if (!id || p.status !== "active" || have.has(id) || unitProps.has(id)) continue;
    const street = p.street1.trim();
    out.push({
      rv_id: id,
      name: p.name?.trim() || street,
      address: [street, p.city, p.state, p.zip].map((x) => x?.trim()).filter(Boolean).join(", "),
    });
  }
  return out;
}

// Add the missing ones. Best-effort: returns how many were added (0 on error),
// so the inspection form still loads if this can't run.
export async function syncInspectionProperties(prisma: PrismaClient): Promise<number> {
  try {
    const [props, listed, hasUnits] = await Promise.all([
      prisma.property.findMany({
        where: { source: "rentvine", status: "active", externalId: { not: null } },
        select: { externalId: true, name: true, street1: true, city: true, state: true, zip: true, status: true },
      }),
      prisma.inspectProperty.findMany({ select: { rv_id: true } }),
      prisma.$queryRaw<{ ok: boolean }[]>`SELECT to_regclass('public.rentvine_units') IS NOT NULL AS ok`,
    ]);
    const units = hasUnits[0]?.ok
      ? await prisma.$queryRaw<UnitRow[]>`SELECT unit_id, property_external_id FROM rentvine_units`
      : [];
    const add = missingInspectionProperties(props, listed, units);
    if (add.length) await prisma.inspectProperty.createMany({ data: add });
    return add.length;
  } catch (e) {
    console.error("[inspections] property sync failed:", e instanceof Error ? e.message : e);
    return 0;
  }
}
