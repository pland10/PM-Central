// Bank Transactions: a deposit categorized "Rent" (or "Owner Contribution",
// which gets the same note and email, worded for it — see depositNoticeKind). Picking Rent sets
// Reimbursable to Yes (see ./annotation-checks.ts), and once the row also has a
// property, a note "Rent was deposited for <property> …" is added to its notes
// thread and emailed to the people chosen in Admin → Rent deposit email
// (./rent-deposit-db.ts). It goes out once per transaction. Pure helpers here.

import type { StaffMember } from "@/lib/work-order-notes";

export const RENT_CATEGORY = "rent";

export function isRentCategory(name: unknown): boolean {
  return typeof name === "string" && name.trim().toLowerCase() === RENT_CATEGORY;
}

const money = (n: number) =>
  `$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// "2026-12-01" → "Dec 1"
function shortDate(iso: string | null): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

// Categories that send the deposit notice: Rent, Owner Contribution (singular
// or plural), and Squatter Watch Management Fee — any case.
export type DepositKind = "rent" | "owner" | "squatter";
export const DEPOSIT_LABEL: Record<DepositKind, string> = {
  rent: "Rent",
  owner: "Owner contribution",
  squatter: "Squatter Watch management fee",
};

export function depositNoticeKind(name: unknown): DepositKind | null {
  if (typeof name !== "string") return null;
  const n = name.trim().toLowerCase();
  if (n === RENT_CATEGORY) return "rent";
  if (n === "owner contribution" || n === "owner contributions") return "owner";
  if (n === "squatter watch management fee") return "squatter";
  return null;
}

type DepositFacts = { property: string; amount: number; date: string | null };

export function depositNote(kind: DepositKind, t: DepositFacts): string {
  const when = shortDate(t.date);
  return `${DEPOSIT_LABEL[kind]} was deposited for ${t.property} (${money(t.amount)}${when ? ` on ${when}` : ""}).`;
}

export function rentDepositNote(t: DepositFacts): string {
  return depositNote("rent", t);
}

// The saved recipient list, kept to real PM Central users (never an arbitrary
// address), each once, lower-cased.
export function cleanRecipientList(list: unknown, staff: StaffMember[]): string[] {
  if (!Array.isArray(list)) return [];
  const known = new Set(staff.map((s) => s.email.toLowerCase()));
  const out: string[] = [];
  for (const v of list) {
    if (typeof v !== "string") continue;
    const e = v.trim().toLowerCase();
    if (known.has(e) && !out.includes(e)) out.push(e);
  }
  return out;
}
