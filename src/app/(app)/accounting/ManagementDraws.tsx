"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { formatCurrencyCents } from "@/lib/format";
import { rentvinePayoutUrl } from "@/lib/externalLinks";
import {
  summarizeByAccount,
  type BatchWithItems,
  type ManagementDrawRow,
} from "@/lib/payout-batches";

// Rentvine Transactions tab: the management-company trust draws (PMI Lighthouse
// + Reimbursable). Tick the payments you're moving from trust → operating and
// "lock in" a batch; batched payments drop off the To-draw list and live under
// Batches, where you can drill in and pull one back out if you made a mistake.
// Locking/removing only records the batch (keyed on Rentvine's payout id) — you
// still move the money at the bank.

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function fmtDate(v: string | null): string {
  if (!v) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(v);
  if (Number.isNaN(d.getTime())) return v || "—";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function ManagementDraws({
  initialRows,
  batches: initialBatches,
  asOf,
  rentvineAccount,
  liveError,
}: {
  initialRows: ManagementDrawRow[];
  batches: BatchWithItems[];
  asOf: string;
  rentvineAccount: string; // Rentvine subdomain, for per-row deep links
  // Set when the live Rentvine draw list couldn't load (busy/timeout). The
  // batches below come from our own DB, so they still show; this just explains
  // why the To-draw list is empty.
  liveError?: string;
}) {
  const router = useRouter();
  const [rows, setRows] = useState<ManagementDrawRow[]>(initialRows);
  const [batches, setBatches] = useState<BatchWithItems[]>(initialBatches);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmedMsg, setConfirmedMsg] = useState("");
  const [bankRef, setBankRef] = useState(""); // Chase transaction # for the pending batch's transfer
  const [error, setError] = useState("");
  const [undo, setUndo] = useState<{ amount: number; bankAccount: string; batchId: number } | null>(null);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  // Editing the Chase transaction # on a confirmed batch (one at a time).
  const [refEdit, setRefEdit] = useState<{ id: number; value: string; busy: boolean; error: string } | null>(null);

  // A batch whose money hasn't been confirmed moved yet locks the screen: the
  // only thing allowed is removing a payment from that batch, until you confirm.
  const pending = batches.find((b) => !b.confirmed) ?? null;
  const locked = !!pending;
  const pendingByAccount = pending ? summarizeByAccount(pending.items) : [];

  const openRows = rows.filter((r) => !r.batched);
  const selectedRows = openRows.filter((r) => selected.has(r.payoutId));
  const selTotal = round2(selectedRows.reduce((s, r) => s + r.amount, 0));
  const selByAccount = summarizeByAccount(selectedRows);
  const allOpenSelected = openRows.length > 0 && selectedRows.length === openRows.length;

  const stats = useMemo(() => {
    const openTotal = round2(openRows.reduce((s, r) => s + r.amount, 0));
    const batchedTotal = round2(batches.reduce((s, b) => s + b.total, 0));
    return { openCount: openRows.length, openTotal, batchedCount: batches.reduce((s, b) => s + b.count, 0), batchedTotal };
  }, [openRows, batches]);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function toggleAll() {
    setSelected(allOpenSelected ? new Set() : new Set(openRows.map((r) => r.payoutId)));
  }
  function start() {
    if (locked) return;
    setUndo(null);
    setConfirmedMsg("");
    setError("");
    setSelecting(true);
  }
  function cancel() {
    setSelecting(false);
    setSelected(new Set());
    setNote("");
  }
  async function saveRef() {
    if (!refEdit || refEdit.busy) return;
    const { id, value } = refEdit;
    setRefEdit({ ...refEdit, busy: true, error: "" });
    try {
      const res = await fetch("/api/accounting/payout-batches/reference", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchId: id, bankReference: value.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data?.error === "string" ? data.error : "Couldn't save the transaction #.");
      const saved = typeof data?.bankReference === "string" ? data.bankReference : value.trim();
      setBatches((prev) => prev.map((b) => (b.id === id ? { ...b, bankReference: saved } : b)));
      setRefEdit(null);
      // Re-sync the server snapshot so navigating away and back doesn't show a
      // stale (pre-save) Router Cache copy.
      router.refresh();
    } catch (e) {
      setRefEdit((cur) => (cur && cur.id === id ? { ...cur, busy: false, error: e instanceof Error ? e.message : "Couldn't save." } : cur));
    }
  }

  function toggleExpand(id: number) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function lockIn() {
    if (selectedRows.length === 0) return;
    setSaving(true);
    setError("");
    const picked = selectedRows;
    try {
      const res = await fetch("/api/accounting/payout-batches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          note: note.trim() || undefined,
          items: picked.map((r) => ({
            payoutId: r.payoutId,
            payee: r.payee,
            bankAccount: r.bankAccount,
            postedDate: r.date,
            memo: r.memo,
            amount: r.amount,
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data?.error === "string" ? data.error : "Couldn't lock the batch.");

      const ids = new Set(picked.map((r) => r.payoutId));
      const stamp = new Date().toISOString();
      setRows((prev) => prev.map((r) => (ids.has(r.payoutId) ? { ...r, batched: true, batchId: data.batchId, batchedAt: stamp } : r)));
      setBatches((prev) => [
        {
          id: data.batchId,
          createdAt: stamp,
          createdBy: "",
          note: note.trim(),
          count: data.count,
          total: data.total,
          confirmed: false,
          confirmedAt: null,
          items: picked.map((r) => ({ payoutId: r.payoutId, payee: r.payee, bankAccount: r.bankAccount, memo: r.memo, postedDate: r.date, amount: r.amount })),
        },
        ...prev,
      ]);
      setUndo(null);
      setExpanded((prev) => new Set(prev).add(data.batchId));
      setSelecting(false);
      setSelected(new Set());
      setNote("");
      // Re-sync the server snapshot so navigating away and back doesn't show a
      // stale (pre-batch) Router Cache copy.
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't lock the batch.");
    } finally {
      setSaving(false);
    }
  }

  async function removeItem(payoutId: string) {
    setError("");
    try {
      const res = await fetch("/api/accounting/payout-batches/remove", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payoutId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.removed) throw new Error(typeof data?.error === "string" ? data.error : "Couldn't remove it.");

      const { amount, bankAccount, batchId } = data.removed as { amount: number; bankAccount: string; batchId: number };
      setUndo({ amount, bankAccount, batchId });
      // Drop the item from its batch (or the whole batch if it's now empty).
      setBatches((prev) =>
        prev
          .map((b) => {
            if (b.id !== batchId) return b;
            const items = b.items.filter((i) => i.payoutId !== payoutId);
            return { ...b, items, count: items.length, total: round2(b.total - amount) };
          })
          .filter((b) => !(b.id === batchId && data.batchEmptied))
      );
      // The payment returns to the To-draw list (if it's still in the window).
      setRows((prev) => prev.map((r) => (r.payoutId === payoutId ? { ...r, batched: false, batchId: null, batchedAt: null } : r)));
      // Re-sync the server snapshot so navigating away and back doesn't show a
      // stale Router Cache copy.
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't remove it.");
    }
  }

  async function confirmMoved(batchId: number) {
    setError("");
    setUndo(null);
    const bankReference = bankRef.trim();
    // Unlock immediately (the save can take a few seconds against a cold DB);
    // revert if it actually fails.
    setBatches((prev) =>
      prev.map((b) => (b.id === batchId ? { ...b, confirmed: true, confirmedAt: new Date().toISOString(), bankReference } : b))
    );
    setConfirmedMsg(`✓ Batch #${batchId} confirmed — the screen is unlocked.`);
    setBankRef("");
    try {
      const res = await fetch("/api/accounting/payout-batches/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchId, bankReference }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(`${typeof data?.error === "string" ? data.error : "Couldn't confirm"} (${res.status})`);
      }
      // Re-sync the server snapshot so navigating away and back doesn't show a
      // stale (pre-confirm) Router Cache copy.
      router.refresh();
    } catch (e) {
      setBatches((prev) => prev.map((b) => (b.id === batchId ? { ...b, confirmed: false, confirmedAt: null, bankReference: "" } : b)));
      setBankRef(bankReference);
      setConfirmedMsg("");
      setError(e instanceof Error ? e.message : "Couldn't confirm — try again.");
    }
  }

  return (
    <div className="mt-4">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm text-slate-500">
          Payments to PMI Lighthouse (management fees &amp; reimbursables) — the money you move from
          trust to operating. Tick the ones you&apos;re taking and lock them into a batch.
        </p>
        {asOf && <span className="text-xs text-slate-400">As of {asOf}</span>}
      </div>

      {liveError && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Couldn&apos;t load live payments from Rentvine right now ({liveError}). Your saved batches
          are below — reload to try the To-draw list again.
        </div>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Tile label="To draw" value={formatCurrencyCents(stats.openTotal)} hint={`${stats.openCount} payment${stats.openCount === 1 ? "" : "s"}`} tone={stats.openCount > 0 ? "amber" : "slate"} />
        <Tile label="Batched" value={formatCurrencyCents(stats.batchedTotal)} hint={`${stats.batchedCount} in ${batches.length} batch${batches.length === 1 ? "" : "es"}`} tone="emerald" />
        <Tile label="All draws" value={formatCurrencyCents(round2(stats.openTotal + stats.batchedTotal))} hint="trust → operating" tone="slate" />
      </div>

      {pending && (
        <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <div className="font-semibold">
            Batch #{pending.id} locked — {formatCurrencyCents(pending.total)} across {pending.count} payment{pending.count === 1 ? "" : "s"}. Move the money, then confirm.
          </div>
          <div className="mt-1">Move to <span className="font-semibold">Operating</span> at the bank:</div>
          <ul className="mt-1 space-y-0.5">
            {pendingByAccount.map((a) => (
              <li key={a.account}>
                <span className="font-semibold">{formatCurrencyCents(a.total)}</span> from {a.account}{" "}
                <span className="text-amber-700/70">({a.count} payment{a.count === 1 ? "" : "s"})</span>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input
              aria-label="Chase transaction #"
              value={bankRef}
              maxLength={100}
              onChange={(e) => setBankRef(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") confirmMoved(pending.id);
              }}
              placeholder="Chase transaction #"
              className="w-48 rounded-md border border-amber-300 bg-white px-2 py-1 text-xs text-slate-800 outline-none focus:border-emerald-500"
            />
            <button
              type="button"
              onClick={() => confirmMoved(pending.id)}
              className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
            >
              Confirm money moved
            </button>
            <span className="text-xs text-amber-800">
              Until you confirm, this screen is locked — you can only remove a payment from the batch below.
            </span>
          </div>
        </div>
      )}

      {undo && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Pulled a payment back out of batch #{undo.batchId}. If you&apos;d already moved the money, move{" "}
          <span className="font-semibold">{formatCurrencyCents(undo.amount)}</span> back from{" "}
          <span className="font-semibold">Operating</span> to{" "}
          <span className="font-semibold">{undo.bankAccount || "Trust"}</span>.
        </div>
      )}

      {confirmedMsg && !error && (
        <p className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">{confirmedMsg}</p>
      )}

      {error && <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {/* Action bar */}
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        {!selecting ? (
          <button type="button" onClick={start} disabled={stats.openCount === 0 || locked} title={locked ? "Confirm the pending batch first" : undefined} className="rounded-md bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-40">
            Pay the management company
          </button>
        ) : (
          <>
            <span className="font-medium text-slate-700">{selectedRows.length} selected · {formatCurrencyCents(selTotal)}</span>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Batch note (optional)"
              aria-label="Batch note"
              className="w-48 rounded border border-slate-300 bg-white px-2 py-1 text-xs outline-none focus:border-brand-500"
            />
            <button type="button" onClick={lockIn} disabled={saving || selectedRows.length === 0} className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-40">
              {saving ? "Locking…" : "Lock in batch"}
            </button>
            <button
              type="button"
              onClick={cancel}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-600 hover:border-slate-400 hover:text-slate-800"
            >
              Cancel
            </button>
          </>
        )}
      </div>

      {selecting && selByAccount.length > 0 && (
        <p className="mb-3 -mt-1 text-xs text-slate-500">
          From: {selByAccount.map((a) => `${a.account} ${formatCurrencyCents(a.total)}`).join(" · ")}
        </p>
      )}

      {openRows.length === 0 ? (
        liveError ? null : (
          <p className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-500">
            Nothing left to draw — every management-company payment in the last 90 days is batched.
          </p>
        )
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                {selecting && (
                  <th className="w-8 px-3 py-2">
                    <input
                      type="checkbox"
                      aria-label="select-all"
                      checked={allOpenSelected}
                      ref={(el) => {
                        if (el) el.indeterminate = selectedRows.length > 0 && selectedRows.length < openRows.length;
                      }}
                      onChange={toggleAll}
                      className="h-4 w-4 accent-brand-500"
                    />
                  </th>
                )}
                <th className="px-3 py-2 font-medium">Date</th>
                <th className="px-3 py-2 font-medium">Payee</th>
                <th className="px-3 py-2 font-medium">Account</th>
                <th className="px-3 py-2 font-medium">Memo</th>
                <th className="px-3 py-2 text-right font-medium">Amount</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {openRows.map((r) => (
                <tr key={r.payoutId} className={`align-top ${selected.has(r.payoutId) ? "bg-brand-50" : ""}`}>
                  {selecting && (
                    <td className="px-3 py-2">
                      <input type="checkbox" aria-label={`select-${r.payoutId}`} checked={selected.has(r.payoutId)} onChange={() => toggle(r.payoutId)} className="h-4 w-4 accent-brand-500" />
                    </td>
                  )}
                  <td className="whitespace-nowrap px-3 py-2 text-slate-500">{fmtDate(r.date)}</td>
                  <td className="px-3 py-2 text-slate-800">{r.payee || "—"}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-slate-600">{r.bankAccount || "—"}</td>
                  <td className="px-3 py-2 text-slate-600">{r.memo || "—"}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-800">{formatCurrencyCents(r.amount)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    <RentvineLink payoutId={r.payoutId} account={rentvineAccount} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {batches.length > 0 && (
        <div className="mt-6">
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">Batches</h2>
          <div className="divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200 bg-white">
            {batches.map((b) => {
              const open = expanded.has(b.id);
              return (
                <div key={b.id}>
                  <div className="flex items-center hover:bg-slate-50">
                    <button
                      type="button"
                      onClick={() => toggleExpand(b.id)}
                      aria-label={`batch-${b.id}`}
                      className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2.5 text-left text-sm"
                    >
                      <span className="text-slate-400">{open ? "▾" : "▸"}</span>
                      <span className="font-medium text-slate-700">#{b.id}</span>
                      <span className="text-slate-500">{fmtDate(b.createdAt)}</span>
                      {b.note && <span className="truncate text-slate-500">— {b.note}</span>}
                      {b.bankReference && <span className="whitespace-nowrap text-xs text-slate-500">Chase # {b.bankReference}</span>}
                      <span className="ml-auto whitespace-nowrap text-slate-500">{b.count} payment{b.count === 1 ? "" : "s"}</span>
                      <span className="w-24 whitespace-nowrap text-right font-semibold tabular-nums text-slate-800">{formatCurrencyCents(b.total)}</span>
                    </button>
                    {b.confirmed && refEdit?.id !== b.id && (
                      <button
                        type="button"
                        aria-label={`edit-chase-${b.id}`}
                        onClick={() => setRefEdit({ id: b.id, value: b.bankReference ?? "", busy: false, error: "" })}
                        className="mr-3 whitespace-nowrap text-xs font-medium text-brand-600 hover:underline"
                        title="Edit the Chase transaction #"
                      >
                        {b.bankReference ? "Edit #" : "+ Chase #"}
                      </button>
                    )}
                  </div>
                  {refEdit?.id === b.id && (
                    <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-3 py-2 text-xs">
                      <input
                        aria-label={`chase-${b.id}`}
                        autoFocus
                        value={refEdit.value}
                        maxLength={100}
                        placeholder="Chase transaction #"
                        onChange={(e) => setRefEdit({ ...refEdit, value: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") saveRef();
                          if (e.key === "Escape") setRefEdit(null);
                        }}
                        className="w-48 rounded-md border border-slate-300 bg-white px-2 py-1 text-slate-800 outline-none focus:border-brand-500"
                      />
                      <button
                        type="button"
                        disabled={refEdit.busy}
                        onClick={saveRef}
                        className="rounded-md bg-brand-600 px-2.5 py-1 font-semibold text-white hover:opacity-90 disabled:opacity-50"
                      >
                        Save
                      </button>
                      <button type="button" onClick={() => setRefEdit(null)} className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-slate-600 hover:bg-slate-50">
                        Cancel
                      </button>
                      {refEdit.error && <span className="text-red-600">{refEdit.error}</span>}
                    </div>
                  )}
                  {open && (
                    <div className="overflow-x-auto border-t border-slate-100 bg-slate-50/50 px-3 py-2">
                      <table className="w-full text-sm">
                        <thead className="text-left text-xs uppercase tracking-wide text-slate-400">
                          <tr>
                            <th className="py-1 pr-3 font-medium">Date</th>
                            <th className="py-1 pr-3 font-medium">Payee</th>
                            <th className="py-1 pr-3 font-medium">Account</th>
                            <th className="py-1 pr-3 font-medium">Memo</th>
                            <th className="py-1 pr-3 text-right font-medium">Amount</th>
                            <th className="py-1 pr-3" />
                            <th className="py-1" />
                          </tr>
                        </thead>
                        <tbody>
                          {b.items.map((it) => (
                            <tr key={it.payoutId} className="align-top">
                              <td className="whitespace-nowrap py-1 pr-3 text-slate-600">{fmtDate(it.postedDate)}</td>
                              <td className="py-1 pr-3 text-slate-700">{it.payee || "—"}</td>
                              <td className="whitespace-nowrap py-1 pr-3 text-slate-600">{it.bankAccount || "—"}</td>
                              <td className="py-1 pr-3 text-slate-600">{it.memo || "—"}</td>
                              <td className="whitespace-nowrap py-1 pr-3 text-right tabular-nums text-slate-800">{formatCurrencyCents(it.amount)}</td>
                              <td className="whitespace-nowrap py-1 pr-3 text-right">
                                <RentvineLink payoutId={it.payoutId} account={rentvineAccount} />
                              </td>
                              <td className="py-1 text-right">
                                <button
                                  type="button"
                                  aria-label={`remove-${it.payoutId}`}
                                  onClick={() => removeItem(it.payoutId)}
                                  className="rounded border border-slate-300 bg-white px-2 py-0.5 text-xs text-slate-600 hover:border-red-400 hover:text-red-600"
                                >
                                  Remove
                                </button>
                              </td>
                            </tr>
                          ))}
                          {b.items.length === 0 && (
                            <tr>
                              <td colSpan={7} className="py-2 text-center text-xs text-slate-400">No payments in this batch.</td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// Opens the exact payment in Rentvine (new tab) using the payout id we already
// store. Renders nothing if we can't build a URL (missing id/account).
function RentvineLink({ payoutId, account }: { payoutId: string; account: string }) {
  const url = rentvinePayoutUrl(payoutId, account);
  if (!url) return null;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`open-in-rentvine-${payoutId}`}
      className="whitespace-nowrap text-xs font-medium text-brand-600 hover:underline"
    >
      Rentvine ↗
    </a>
  );
}

const TILE_TONES: Record<string, string> = {
  emerald: "text-emerald-700",
  amber: "text-amber-700",
  slate: "text-slate-800",
};

function Tile({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone: keyof typeof TILE_TONES }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3">
      <div className="text-xs uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-1 text-xl font-semibold ${TILE_TONES[tone]}`}>{value}</div>
      {hint && <div className="mt-0.5 text-[11px] text-slate-400">{hint}</div>}
    </div>
  );
}
