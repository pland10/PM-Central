"use client";

import { useState } from "react";

// Admin → Transaction filters: the bank accounts whose transactions never go
// into QuickBooks (trust accounts). Their rows on Accounting → Bank
// Transactions show "N/A (trust)" and count as done for QuickBooks.
export function QbExemptManager({ initial, knownAccounts }: { initial: string[]; knownAccounts: string[] }) {
  const [list, setList] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const has = (a: string) => list.some((x) => x.toLowerCase() === a.toLowerCase());
  const known = (a: string) => knownAccounts.some((k) => k.trim().toLowerCase() === a.trim().toLowerCase());

  async function save(next: string[]) {
    const prev = list;
    setList(next);
    setError(null);
    const res = await fetch("/api/admin/qb-exempt", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accounts: next }),
    });
    if (!res.ok) {
      setList(prev);
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      setError(j.error || `Couldn't save (HTTP ${res.status}).`);
    }
  }

  const addable = knownAccounts.filter((a) => !has(a));
  return (
    <section className="mt-10">
      <h2 className="text-lg font-semibold tracking-tight">Accounts that don&apos;t go into QuickBooks</h2>
      <p className="mt-1 mb-3 text-sm text-slate-500">
        Trust accounts. Their transactions on Bank Transactions show “N/A (trust)” instead of the QuickBooks checkbox,
        aren&apos;t counted as “Not in QuickBooks”, and can be archived once they&apos;re in Rentvine (or not reimbursable).
        Matched on the Account name exactly.
      </p>
      {error && <p className="mb-2 text-sm text-red-600">{error}</p>}
      <ul className="mb-3 space-y-1">
        {list.map((a) => (
          <li key={a} className="flex items-center gap-3 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm">
            <span className="font-medium text-slate-800">{a}</span>
            {!known(a) && (
              <span className="text-xs text-amber-700">Doesn&apos;t match any account on Bank Transactions — renamed?</span>
            )}
            <button
              onClick={() => save(list.filter((x) => x !== a))}
              aria-label={`Remove ${a}`}
              className="ml-auto text-xs text-red-600 hover:underline"
            >
              Remove
            </button>
          </li>
        ))}
        {list.length === 0 && <li className="text-sm text-slate-400">None — every account goes into QuickBooks.</li>}
      </ul>
      {addable.length > 0 && (
        <select
          aria-label="Add an account"
          value=""
          onChange={(e) => e.target.value && save([...list, e.target.value])}
          className="rounded-md border border-slate-300 px-2 py-1.5 text-sm"
        >
          <option value="">+ Add an account…</option>
          {addable.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
      )}
    </section>
  );
}
