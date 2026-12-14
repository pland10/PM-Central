// Owner Draws: the payments received for each owner (portfolio) in the month,
// with whether each has cleared. Read from the Neon `payments` table that
// settlement_sync.py (leadsimple-search) fills from Rentvine — the same data as
// the dashboard's Payments pane. Pure helpers here (client-safe); the query is
// ./owner-draw-payments-db.ts.

export type PaymentStatus = "cleared" | "pending" | "returned" | "non_ach";

export type DrawPayment = {
  id: string; // rvpay_<id> tenant payment, rvown_<id> owner contribution
  kind: "rent" | "owner";
  payer: string | null; // tenant (blank without tenant-name access) or the owner
  property: string | null;
  propertyId: string | null; // Rentvine property (unit); two can share an address
  propertyName: string | null; // its Rentvine name, e.g. "Main"
  amount: number;
  datePosted: string | null; // YYYY-MM-DD
  status: PaymentStatus | string;
  clearDate: string | null;
  expectedClear: string | null;
  returnDate: string | null;
};

export type PaymentDbRow = {
  source_id: string;
  portfolio_id: string | null;
  status: string;
  amount: number | string;
  tenant: string | null;
  property_address: string | null;
  property_id?: string | null;
  property_name?: string | null;
  date_posted: string | null;
  clear_date: string | null;
  expected_clear: string | null;
  return_date: string | null;
};

// Rows → payments per portfolio id, oldest first. Voided payments and rows
// without a portfolio are left out.
export function groupDrawPayments(rows: PaymentDbRow[], view: { tenantNames: boolean }): Record<string, DrawPayment[]> {
  const out: Record<string, DrawPayment[]> = {};
  for (const r of rows) {
    if (!r.portfolio_id || r.status === "voided") continue;
    const kind = r.source_id.startsWith("rvown_") ? "owner" : "rent";
    (out[String(r.portfolio_id)] ??= []).push({
      id: r.source_id,
      kind,
      payer: kind === "rent" && !view.tenantNames ? null : r.tenant || null,
      property: r.property_address || null,
      propertyId: r.property_id || null,
      propertyName: r.property_name || null,
      amount: Math.round(Number(r.amount) * 100) / 100 || 0,
      datePosted: r.date_posted,
      status: r.status,
      clearDate: r.clear_date,
      expectedClear: r.expected_clear,
      returnDate: r.return_date,
    });
  }
  for (const list of Object.values(out)) list.sort((a, b) => (a.datePosted ?? "").localeCompare(b.datePosted ?? ""));
  return out;
}

const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export function paymentStatus(p: DrawPayment): { label: string; tone: "green" | "amber" | "red" | "slate" } {
  switch (p.status) {
    case "cleared":
      return { label: p.clearDate ? `Cleared ${day(p.clearDate)}` : "Cleared", tone: "green" };
    case "pending":
      return { label: p.expectedClear ? `Pending · clears ~${day(p.expectedClear)}` : "Pending", tone: "amber" };
    case "returned":
      return { label: p.returnDate ? `Returned ${day(p.returnDate)}` : "Returned", tone: "red" };
    case "non_ach":
      return { label: "Received (not ACH)", tone: "slate" };
    default:
      return { label: p.status, tone: "slate" };
  }
}

// Money in hand vs still clearing (a returned payment is neither).
export function paymentTotals(list: DrawPayment[]): { cleared: number; pending: number } {
  let cleared = 0;
  let pending = 0;
  for (const p of list) {
    if (p.status === "cleared" || p.status === "non_ach") cleared += p.amount;
    else if (p.status === "pending") pending += p.amount;
  }
  return { cleared: Math.round(cleared * 100) / 100, pending: Math.round(pending * 100) / 100 };
}

// Payments that haven't cleared yet (pending, or returned). Cleared and
// non-ACH payments are done. Colors the "N payments" link on Owner Draws.
export function notClearedCount(list: DrawPayment[]): number {
  return list.filter((p) => p.status !== "cleared" && p.status !== "non_ach").length;
}

export { day as paymentDay };
