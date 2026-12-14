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
    const out: Record<string, DrawUnit[]> = {};
    for (const p of props) {
      const pid = bare(p.portfolio?.externalId);
      const id = bare(p.externalId);
      if (!pid || !id) continue;
      (out[pid] ??= []).push({ id, street: p.street1 || p.name || `Property ${id}` });
    }
    return out;
  } catch (e) {
    console.error("[owner-draws] units load failed:", e instanceof Error ? e.message : e);
    return {};
  }
}
