// Bank accounts whose transactions never go into QuickBooks — the trust
// accounts (rule from Paul, Dec 2026). On Accounting → Bank Transactions their
// rows show "N/A (trust)" instead of the In QuickBooks checkbox and count as
// done for QuickBooks everywhere: the "Not in QuickBooks" count, archiving and
// the Management dashboard. Applied when read, so nothing stored changes.
// Editable in Admin → Transaction filters (src/lib/qb-exempt-db.ts).

export const DEFAULT_QB_EXEMPT_ACCOUNTS = ["Trust", "Escrow - Standard"];

const norm = (s: string) => s.trim().toLowerCase();

// Exact match on the Account column (case / outer spaces ignored).
export function isQbExempt(accountName: string, exempt: string[]): boolean {
  const a = norm(accountName || "");
  return !!a && exempt.some((e) => norm(e) === a);
}

// Recorded in QuickBooks, or doesn't need to be.
export function qbDone(r: { accountName: string; recordedQuickbooks: boolean }, exempt: string[]): boolean {
  return r.recordedQuickbooks || isQbExempt(r.accountName, exempt);
}

export function cleanAccountList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const v of raw) {
    if (typeof v !== "string") continue;
    const s = v.trim().slice(0, 100);
    if (s && !out.some((o) => norm(o) === norm(s))) out.push(s);
  }
  return out;
}
