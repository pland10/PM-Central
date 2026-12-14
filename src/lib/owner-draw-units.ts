// Owner Draws: an owner (Rentvine portfolio) with two or more properties —
// e.g. a Main house and a Cottage at one address — gets a per-unit breakdown
// under their row. Rentvine still pays the owner one distribution for the
// whole portfolio; this only shows where the money came from and went.
// Client-safe (pure).

import type { DrawPayment } from "@/lib/owner-draw-payments";
import type { DrawBill } from "@/lib/owner-draws";
import { round2 } from "@/lib/owner-draws";

export type DrawUnit = { id: string; street: string }; // bare Rentvine property id
export type UnitLine = { key: string; label: string; received: number; pending: number; bills: number };

const RECEIVED = new Set(["cleared", "non_ach"]);

export function unitBreakdown(args: { units: DrawUnit[]; payments: DrawPayment[]; bills: DrawBill[] }): UnitLine[] {
  const { units, payments, bills } = args;
  if (units.length < 2) return [];
  const known = new Set(units.map((u) => u.id));
  // Rentvine's own name for each property ("Main", "Cottage"), where we have it.
  const names = new Map<string, string>();
  for (const p of payments) if (p.propertyId && p.propertyName) names.set(p.propertyId, p.propertyName);
  for (const b of bills) if (b.propertyId && b.unit) names.set(b.propertyId, b.unit);
  const streetCount = new Map<string, number>();
  for (const u of units) streetCount.set(u.street, (streetCount.get(u.street) ?? 0) + 1);

  const lines = new Map<string, UnitLine>();
  for (const u of units) {
    const label = names.get(u.id) || ((streetCount.get(u.street) ?? 0) > 1 ? `${u.street} (#${u.id})` : u.street);
    lines.set(u.id, { key: u.id, label, received: 0, pending: 0, bills: 0 });
  }
  const other: UnitLine = { key: "", label: "Not tied to a unit", received: 0, pending: 0, bills: 0 };
  const lineFor = (id: string | null | undefined) => (id && known.has(id) ? lines.get(id)! : other);

  for (const p of payments) {
    const l = lineFor(p.propertyId);
    if (RECEIVED.has(p.status)) l.received += p.amount;
    else if (p.status === "pending") l.pending += p.amount;
  }
  for (const b of bills) lineFor(b.propertyId).bills += b.amount;

  const out = [...lines.values()];
  if (other.received || other.pending || other.bills) out.push(other);
  return out.map((l) => ({ ...l, received: round2(l.received), pending: round2(l.pending), bills: round2(l.bills) }));
}
