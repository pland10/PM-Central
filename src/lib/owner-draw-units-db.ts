import { prisma } from "@/lib/prisma";
import type { DrawUnit } from "@/lib/owner-draw-units";

// Each owner's (Rentvine portfolio's) active properties, keyed by the bare
// portfolio id the Owner Draws rows use. Only owners with 2+ properties get a
// per-unit breakdown (src/lib/owner-draw-units.ts). Empty on failure, so the
// page still loads.
const bare = (externalId: string | null | undefined) => String(externalId ?? "").split(":").pop()?.trim() ?? "";

export async function loadDrawUnits(): Promise<Record<string, DrawUnit[]>> {
  try {
    const props = await prisma.property.findMany({
      where: { source: "rentvine", status: "active", portfolioId: { not: null } },
      select: { externalId: true, street1: true, name: true, portfolio: { select: { externalId: true } } },
      orderBy: { externalId: "asc" },
    });
    // A multi-unit building (2+ active Rentvine units) gets one entry per
    // unit, so e.g. a 3-unit house shows 3 rows. Without the units table it
    // stays one entry.
    const inside = new Map<string, { unitId: string; name: string }[]>();
    try {
      const rows = await prisma.$queryRaw<{ unit_id: string; property_external_id: string; name: string }[]>`
        SELECT unit_id, property_external_id, name FROM rentvine_units
        WHERE is_active ORDER BY property_external_id, name`;
      for (const r of rows ?? []) {
        const key = bare(r.property_external_id);
        const list = inside.get(key) ?? [];
        list.push({ unitId: String(r.unit_id), name: r.name || `Unit ${r.unit_id}` });
        inside.set(key, list);
      }
    } catch (e) {
      console.error("[owner-draws] rentvine_units load failed:", e instanceof Error ? e.message : e);
    }
    const out: Record<string, DrawUnit[]> = {};
    for (const p of props) {
      const pid = bare(p.portfolio?.externalId);
      const id = bare(p.externalId);
      if (!pid || !id) continue;
      const street = p.street1 || p.name || `Property ${id}`;
      const us = inside.get(id) ?? [];
      if (us.length >= 2) {
        for (const u of us) (out[pid] ??= []).push({ id: `${id}:${u.unitId}`, street, name: u.name, propertyId: id });
      } else {
        (out[pid] ??= []).push({ id, street });
      }
    }
    return out;
  } catch (e) {
    console.error("[owner-draws] units load failed:", e instanceof Error ? e.message : e);
    return {};
  }
}
