// Owner Draws: an owner (Rentvine portfolio) with two or more properties —
// e.g. a Main house and a Cottage at one address — gets one sub-row per unit.
// Rentvine still pays the owner one distribution for the whole portfolio, and
// that payout carries no property, so there is no true per-unit balance: each
// unit shows what it took in and paid out this month (trust bank lines tagged
// with the property), its own reserve (set per property in Rentvine), its
// payments and its unpaid bills. Client-safe (pure).

import type { DrawPayment } from "@/lib/owner-draw-payments";
import type { DrawBill, ReportRow } from "@/lib/owner-draws";
import { money, round2 } from "@/lib/owner-draws";

export type DrawUnit = { id: string; street: string }; // bare Rentvine property id
export type UnitCash = { moneyIn: number; moneyOut: number };
// A unit's numbers typed in for a month (owner_draw_units). null = not entered.
export type DrawUnitRecord = {
  portfolioId: string;
  propertyId: string;
  balance: number | null;
  reserve: number | null;
  unpaid: number | null;
};
export type UnitLine = {
  key: string;
  label: string;
  received: number;
  pending: number;
  bills: number;
  payments: DrawPayment[];
  billList: DrawBill[];
  moneyIn: number | null; // null = Rentvine's ledger wasn't available
  moneyOut: number | null;
  net: number | null;
  reserve: number | null;
};

const RECEIVED = new Set(["cleared", "non_ach"]);

// A report cell that is an id, or an object carrying one.
function idOf(v: unknown, key: string): string {
  if (v && typeof v === "object") return idOf((v as Record<string, unknown>)[key], key);
  return v == null ? "" : String(v).trim();
}

// Rentvine "Properties" report → each property's own reserve and its owner.
export function parseUnitReserves(rows: ReportRow[]): Record<string, { portfolioId: string; reserve: number }> {
  const out: Record<string, { portfolioId: string; reserve: number }> = {};
  for (const r of rows) {
    if (r?.rowTypeID !== 3 || !r.data) continue;
    const id = idOf(r.data.propertyID, "propertyID");
    const portfolioId = idOf(r.data.portfolioID, "portfolioID");
    if (!id || !portfolioId) continue;
    out[id] = { portfolioId, reserve: round2(money(r.data.reserveAmount)) };
  }
  return out;
}

// The owners' trust bank account (1001 "Residential Trust Bank Account").
// The security-deposit bank account holds tenants' money, not the owner's.
const isTrustCash = (d: Record<string, unknown>) =>
  String(d.accountNumber ?? "").trim() === "1001" || /trust bank account/i.test(String(d.accountName ?? ""));

// Rentvine "General Ledger" (cash basis) rows → money into / out of the trust
// account per property. Owner distributions have no property, so they drop out.
export function parseUnitCash(rows: ReportRow[]): Record<string, UnitCash> {
  const out: Record<string, UnitCash> = {};
  for (const r of rows) {
    if (r?.rowTypeID !== 3 || !r.data || !isTrustCash(r.data)) continue;
    const id = idOf(r.data.propertyID, "propertyID");
    if (!id) continue;
    const c = (out[id] ??= { moneyIn: 0, moneyOut: 0 });
    c.moneyIn = round2(c.moneyIn + money(r.data.debit));
    c.moneyOut = round2(c.moneyOut + money(r.data.credit));
  }
  return out;
}

export function unitBreakdown(args: {
  units: DrawUnit[];
  payments: DrawPayment[];
  bills: DrawBill[];
  cash?: Record<string, UnitCash>;
  reserves?: Record<string, number>;
}): UnitLine[] {
  const { units, payments, bills, cash, reserves } = args;
  if (units.length < 2) return [];
  const known = new Set(units.map((u) => u.id));
  // Rentvine's own name for each property ("Main", "Cottage"), where we have it.
  const names = new Map<string, string>();
  for (const p of payments) if (p.propertyId && p.propertyName) names.set(p.propertyId, p.propertyName);
  for (const b of bills) if (b.propertyId && b.unit) names.set(b.propertyId, b.unit);
  const streetCount = new Map<string, number>();
  for (const u of units) streetCount.set(u.street, (streetCount.get(u.street) ?? 0) + 1);

  const blank = (key: string, label: string): UnitLine => ({
    key,
    label,
    received: 0,
    pending: 0,
    bills: 0,
    payments: [],
    billList: [],
    moneyIn: null,
    moneyOut: null,
    net: null,
    reserve: null,
  });
  const lines = new Map<string, UnitLine>();
  for (const u of units) {
    const label = names.get(u.id) || ((streetCount.get(u.street) ?? 0) > 1 ? `${u.street} (#${u.id})` : u.street);
    const line = blank(u.id, label);
    if (cash) {
      const c = cash[u.id] ?? { moneyIn: 0, moneyOut: 0 };
      line.moneyIn = c.moneyIn;
      line.moneyOut = c.moneyOut;
      line.net = round2(c.moneyIn - c.moneyOut);
    }
    if (reserves) line.reserve = reserves[u.id] ?? 0;
    lines.set(u.id, line);
  }
  const other = blank("", "Not tied to a unit");
  const lineFor = (id: string | null | undefined) => (id && known.has(id) ? lines.get(id)! : other);

  for (const p of payments) {
    const l = lineFor(p.propertyId);
    l.payments.push(p);
    if (RECEIVED.has(p.status)) l.received += p.amount;
    else if (p.status === "pending") l.pending += p.amount;
  }
  for (const b of bills) {
    const l = lineFor(b.propertyId);
    l.billList.push(b);
    l.bills += b.amount;
  }

  const out = [...lines.values()];
  if (other.payments.length || other.billList.length) out.push(other);
  return out.map((l) => ({ ...l, received: round2(l.received), pending: round2(l.pending), bills: round2(l.bills) }));
}
