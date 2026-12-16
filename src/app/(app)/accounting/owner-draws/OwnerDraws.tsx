"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { formatCurrencyCents } from "@/lib/format";
import { applyRecord, monthLabel, round2, type DrawBill, type DrawRecord, type DrawRow } from "@/lib/owner-draws";
import type { NoteSummary } from "@/lib/work-order-notes-db";
import { NotesCell } from "@/app/(app)/work-orders/NotesCell";
import { NotesPanel } from "@/components/NotesPanel";
import { notClearedCount, paymentDay, paymentStatus, paymentTotals, type DrawPayment } from "@/lib/owner-draw-payments";
import { unitBreakdown, type DrawUnit, type DrawUnitRecord, type UnitLine } from "@/lib/owner-draw-units";

// Accounting → Owner Draws table (replaces the monthly Owner Draws sheet).
// Balance / Reserve / Unpaid bills come from Rentvine and can be edited for the
// month (the Rentvine figure stays visible, with a reset). Due to owner is
// worked out. The coordinator ticks Paid; only the approver ticks Approve.
// Approving freezes the figures; changing a number afterwards takes the
// approval back. A paid row is locked.

type Field = "balance" | "reserve" | "unpaid";
const FIELD_LABEL: Record<Field, string> = { balance: "Balance", reserve: "Reserve", unpaid: "Unpaid bills" };
type Filter = "all" | "waiting" | "approved" | "paid" | "negative" | "locked" | "live" | "bills" | "pending" | "multi";
type SortKey = "name" | Field | "due";
const SORT_LABEL: Record<SortKey, string> = { name: "Owner", balance: "Balance", reserve: "Reserve", unpaid: "Unpaid bills", due: "Due to owner" };

const fmt2 = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const parseAmount = (s: string): number | null => {
  const t = s.replace(/[$,\s]/g, "");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? round2(n) : NaN;
};
const shortDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" }) : "";

export function OwnerDraws({
  month,
  months,
  isCurrent,
  initialRows,
  canApprove,
  rentvineAccount,
  noteSummaries = {},
  payments,
  units = {},
  unitReserves,
  unitError,
  unitRecords = [],
}: {
  month: string;
  months: string[];
  isCurrent: boolean;
  initialRows: DrawRow[];
  canApprove: boolean;
  rentvineAccount: string;
  noteSummaries?: Record<string, NoteSummary>; // notes thread per owner: count + latest
  // Payments received this month per owner, cleared or pending. Absent = the
  // viewer can't see tenant payments (no link at all).
  payments?: Record<string, DrawPayment[]>;
  // Each owner's Rentvine properties; owners with 2+ get a per-unit breakdown.
  units?: Record<string, DrawUnit[]>;
  // Each property's own reserve, live from Rentvine (current month).
  unitReserves?: Record<string, number>;
  unitError?: string; // why unitReserves are missing
  // Numbers typed in for each unit this month (owners with 2+ units).
  unitRecords?: DrawUnitRecord[];
}) {
  const router = useRouter();
  const [rows, setRows] = useState(initialRows);
  // router.refresh() hands down fresh rows; take them (useState alone would keep the old ones).
  const [loadedRows, setLoadedRows] = useState(initialRows);
  if (initialRows !== loadedRows) {
    setLoadedRows(initialRows);
    setRows(initialRows);
  }
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [error, setError] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [openPay, setOpenPay] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 } | null>(null);
  const [openUnit, setOpenUnit] = useState<Record<string, boolean>>({}); // "pay:<pid>:<unit>" / "bills:<pid>:<unit>"
  const toggleUnit = (k: string) => setOpenUnit((o) => ({ ...o, [k]: !o[k] }));
  const [unitRecs, setUnitRecs] = useState(unitRecords);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({}); // owner → unit rows hidden
  const unitRec = (pid: string, propertyId: string) =>
    unitRecs.find((u) => u.portfolioId === pid && u.propertyId === propertyId);
  const [notes, setNotes] = useState(noteSummaries);
  const [notesFor, setNotesFor] = useState<DrawRow | null>(null);

  // Live collaboration: poll the saved records (not Rentvine) every 15s and on
  // window focus, so one person's lock/approve/paid shows up on another's screen
  // without a hard refresh. Busy rows (mid-save locally) are left alone.
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const lastSig = useRef("");
  useEffect(() => {
    if (!isCurrent) return;
    let alive = true;
    async function poll() {
      try {
        const res = await fetch(`/api/accounting/owner-draws?month=${month}`);
        if (!res.ok || !alive) return;
        const data = (await res.json().catch(() => ({}))) as { records?: DrawRecord[]; unitRecords?: DrawUnitRecord[] };
        if (!alive || !data.records) return;
        const sig = JSON.stringify([data.records, data.unitRecords ?? null]);
        if (sig === lastSig.current) return; // nothing changed since last poll
        lastSig.current = sig;
        const byId = new Map(data.records.map((r) => [r.portfolioId, r]));
        let unfroze = false;
        const next = rowsRef.current.map((r) => {
          if (busyRef.current[r.portfolioId]) return r; // don't clobber a local edit
          const rec = byId.get(r.portfolioId);
          const applied = rec ? applyRecord(r, rec) : r;
          if (r.frozen && !applied.frozen) unfroze = true;
          return applied;
        });
        setRows(next);
        if (data.unitRecords) setUnitRecs(data.unitRecords);
        // A row went back to live elsewhere — re-pull today's Rentvine figures.
        if (unfroze) router.refresh();
      } catch {
        /* transient — try again next tick */
      }
    }
    const id = setInterval(poll, 15000);
    const onFocus = () => poll();
    window.addEventListener("focus", onFocus);
    return () => {
      alive = false;
      clearInterval(id);
      window.removeEventListener("focus", onFocus);
    };
  }, [isCurrent, month, router]);

  async function save(row: DrawRow, body: Record<string, unknown>): Promise<boolean> {
    setError("");
    setBusy((b) => ({ ...b, [row.portfolioId]: true }));
    try {
      const res = await fetch("/api/accounting/owner-draws", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ month, portfolioId: row.portfolioId, ...body }),
      });
      const data = (await res.json().catch(() => ({}))) as { record?: DrawRecord | null; unitRecords?: DrawUnitRecord[]; error?: string };
      if (!res.ok || (data.record === undefined && !data.unitRecords)) {
        setError(`${row.name}: ${data.error || "Couldn't save."}`);
        return false;
      }
      if (data.unitRecords) setUnitRecs(data.unitRecords);
      if (!data.record) return true;
      const wasFrozen = row.frozen;
      const next = applyRecord(row, data.record);
      setRows((rs) => rs.map((r) => (r.portfolioId === row.portfolioId ? next : r)));
      // Back to live numbers after being frozen: reload to get today's Rentvine figures.
      if (wasFrozen && !next.frozen && isCurrent) router.refresh();
      return true;
    } catch {
      setError(`${row.name}: couldn't save — check your connection.`);
      return false;
    } finally {
      setBusy((b) => ({ ...b, [row.portfolioId]: false }));
    }
  }

  async function setNumber(row: DrawRow, field: Field, raw: string) {
    const value = parseAmount(raw);
    if (Number.isNaN(value)) {
      setError(`${row.name}: "${raw}" isn't an amount.`);
      return;
    }
    const current = row.figures.edited[field] ? row.figures[field] : null;
    const target = value === row.rentvine[field] && !row.figures.edited[field] ? null : value;
    if (target === current || (target === null && !row.figures.edited[field])) return;
    if (row.approvedAt && !window.confirm("Changing a number takes back the approval. Continue?")) return;
    await save(row, { action: "set", field, value: target });
  }

  // One unit's number: typed amount, or empty = back to its default.
  async function setUnitNumber(row: DrawRow, line: UnitLine, field: Field, raw: string, stored: number | null) {
    const value = raw.trim() === "" ? null : parseAmount(raw);
    if (Number.isNaN(value)) {
      setError(`${line.label}: "${raw}" isn't an amount.`);
      return;
    }
    if (value === stored) return;
    await save(row, { propertyId: line.key, action: "unitSet", field, value });
  }

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = rows.filter((r) => {
      if (q && !`${r.name} ${r.owners.join(" ")}`.toLowerCase().includes(q)) return false;
      if (filter === "waiting") return !r.approvedAt && !r.paidAt;
      if (filter === "approved") return !!r.approvedAt && !r.paidAt;
      if (filter === "paid") return !!r.paidAt;
      if (filter === "negative") return r.figures.due < 0;
      if (filter === "locked") return r.locked;
      if (filter === "live") return !r.locked;
      if (filter === "bills") return r.figures.unpaid > 0;
      if (filter === "pending") return notClearedCount(payments?.[r.portfolioId] ?? []) > 0;
      if (filter === "multi") return (units[r.portfolioId]?.length ?? 0) >= 2;
      return true;
    });
    if (!sort) return list;
    const val = (r: DrawRow) => (sort.key === "name" ? r.name.toLowerCase() : sort.key === "due" ? r.figures.due : r.figures[sort.key]);
    return [...list].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
  }, [rows, query, filter, sort, payments, units]);

  const sortBy = (key: SortKey) =>
    setSort((s) => (s?.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: 1 }));
  const header = (key: SortKey, align: string) => (
    <th
      className={`px-3 py-2 ${align}`}
      aria-sort={sort?.key === key ? (sort.dir === 1 ? "ascending" : "descending") : undefined}
    >
      <button type="button" aria-label={`Sort by ${SORT_LABEL[key]}`} onClick={() => sortBy(key)} className="uppercase hover:text-ink">
        {SORT_LABEL[key]}
        {sort?.key === key ? (sort.dir === 1 ? " ▲" : " ▼") : ""}
      </button>
    </th>
  );

  const totalDue = round2(rows.reduce((s, r) => s + Math.max(0, r.figures.due), 0));
  const lockedCount = rows.filter((r) => r.locked).length;
  const approved = rows.filter((r) => r.approvedAt).length;
  const paid = rows.filter((r) => r.paidAt).length;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs font-medium text-slate-500">
            Month
            <select
              aria-label="Month"
              value={month}
              onChange={(e) => router.push(`/accounting/owner-draws?month=${e.target.value}`)}
              className="mt-1 block rounded-md border border-slate-300 px-2 py-1.5 text-sm text-ink"
            >
              {months.map((m) => (
                <option key={m} value={m}>
                  {monthLabel(m)}
                </option>
              ))}
            </select>
          </label>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search owners…"
            className="rounded-md border border-slate-300 px-2 py-1.5 text-sm"
          />
          <select
            aria-label="Show"
            value={filter}
            onChange={(e) => setFilter(e.target.value as Filter)}
            className="rounded-md border border-slate-300 px-2 py-1.5 text-sm"
          >
            <option value="all">All owners</option>
            <option value="locked">Locked</option>
            <option value="live">Not locked (live)</option>
            <option value="waiting">Waiting for approval</option>
            <option value="approved">Approved, not paid</option>
            <option value="paid">Paid</option>
            <option value="negative">Due is negative</option>
            <option value="bills">Has unpaid bills</option>
            {payments && <option value="pending">Has payments not cleared</option>}
            <option value="multi">Owners with 2+ units</option>
          </select>
        </div>
        <div className="flex gap-4 text-sm text-slate-600">
          <span>
            Due to owners: <strong data-testid="total-due" className="text-ink">{formatCurrencyCents(totalDue)}</strong>
          </span>
          <span>
            Locked {lockedCount}/{rows.length}
          </span>
          <span>
            Approved {approved}/{rows.length}
          </span>
          <span>
            Paid {paid}/{rows.length}
          </span>
        </div>
      </div>

      {!isCurrent && (
        <p className="mb-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">
          {monthLabel(month)} — showing what was saved that month. Live Rentvine numbers are only on the current month.
        </p>
      )}
      {isCurrent && unitError && Object.values(units).some((l) => l.length >= 2) && (
        <p className="mb-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Unit figures from Rentvine aren&apos;t available: {unitError} Units can still be filled in by hand.
        </p>
      )}
      {error && (
        <p role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}

      <div className="max-h-[70vh] overflow-auto rounded-lg border border-slate-200 bg-white">
        <table className="min-w-full text-sm">
          <thead className="sticky top-0 z-10 bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
            <tr>
              {header("name", "")}
              {header("balance", "text-right")}
              {header("reserve", "text-right")}
              {header("unpaid", "text-right")}
              {header("due", "text-right")}
              <th className="px-3 py-2 text-center">Locked</th>
              <th className="px-3 py-2 text-center">Approved</th>
              <th className="px-3 py-2 text-center">Paid</th>
              <th className="px-3 py-2">Notes</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {shown.map((r) => {
              const editDisabled = r.locked || !!r.paidAt || busy[r.portfolioId];
              return (
                <Fragment key={r.portfolioId}>
                  <tr aria-label={r.name} className={r.paidAt ? "bg-emerald-50/40" : r.approvedAt ? "bg-sky-50/40" : ""}>
                    <td className="px-3 py-2 align-top">
                      <a
                        href={`https://${rentvineAccount}.rentvine.com/portfolios/${r.portfolioId}`}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`Open ${r.name} in Rentvine`}
                        className="font-medium text-ink hover:text-brand-600 hover:underline"
                      >
                        {r.name}
                      </a>
                      {(units[r.portfolioId]?.length ?? 0) >= 2 && (
                        <button
                          type="button"
                          aria-label={`${collapsed[r.portfolioId] ? "Show" : "Hide"} units for ${r.name}`}
                          aria-expanded={!collapsed[r.portfolioId]}
                          onClick={() => setCollapsed((c) => ({ ...c, [r.portfolioId]: !c[r.portfolioId] }))}
                          className="ml-1.5 rounded px-1 text-xs text-slate-500 hover:bg-slate-100 hover:text-ink"
                        >
                          {collapsed[r.portfolioId] ? "▸" : "▾"} {units[r.portfolioId].length} units
                        </button>
                      )}
                      {r.owners.length > 0 && r.owners.join(" & ") !== r.name && (
                        <div className="text-xs text-slate-500">{r.owners.join(" & ")}</div>
                      )}
                      {r.hold && (
                        <span className="mt-1 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-800">
                          On hold in Rentvine
                        </span>
                      )}
                      {isCurrent && r.locked && (
                        <span className="mt-1 ml-1 inline-block rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                          Locked
                        </span>
                      )}
                    </td>
                    {(["balance", "reserve", "unpaid"] as Field[]).map((f) => (
                      <td key={f} className="px-3 py-2 text-right align-top">
                        <AmountInput
                          label={`${FIELD_LABEL[f]} for ${r.name}`}
                          value={r.figures[f]}
                          edited={r.figures.edited[f]}
                          disabled={editDisabled}
                          onCommit={(raw) => setNumber(r, f, raw)}
                        />
                        {r.figures.edited[f] && (
                          <div className="mt-0.5 text-xs text-slate-500">
                            Rentvine: {formatCurrencyCents(r.rentvine[f])}{" "}
                            {!r.paidAt && !r.locked && (
                              <button
                                type="button"
                                aria-label={`Reset ${FIELD_LABEL[f].toLowerCase()} for ${r.name}`}
                                onClick={() => save(r, { action: "set", field: f, value: null })}
                                className="text-brand-600 hover:underline"
                              >
                                reset
                              </button>
                            )}
                          </div>
                        )}
                        {f === "reserve" && r.lastReserveLoweredBy > 0 && (
                          <div className="mt-0.5 text-xs text-amber-700">
                            Held {formatCurrencyCents(r.lastReserveLoweredBy)} less last month
                          </div>
                        )}
                        {f === "balance" && (payments?.[r.portfolioId]?.length ?? 0) > 0 && (
                          <button
                            type="button"
                            onClick={() => setOpenPay((o) => ({ ...o, [r.portfolioId]: !o[r.portfolioId] }))}
                            title={notClearedCount(payments![r.portfolioId]) ? `${notClearedCount(payments![r.portfolioId])} not cleared yet` : "All cleared"}
                            className={`mt-0.5 block w-full text-right text-xs font-medium hover:underline ${
                              notClearedCount(payments![r.portfolioId]) ? "text-red-600" : "text-emerald-600"
                            }`}
                          >
                            {payments![r.portfolioId].length} {payments![r.portfolioId].length === 1 ? "payment" : "payments"}
                          </button>
                        )}
                        {f === "unpaid" && r.bills.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setOpen((o) => ({ ...o, [r.portfolioId]: !o[r.portfolioId] }))}
                            className="mt-0.5 block w-full text-right text-xs text-brand-600 hover:underline"
                          >
                            {r.bills.length} {r.bills.length === 1 ? "bill" : "bills"}
                          </button>
                        )}
                      </td>
                    ))}
                    <td className="px-3 py-2 text-right align-top">
                      <span
                        data-testid={`due-${r.portfolioId}`}
                        className={`font-semibold tabular-nums ${r.figures.due < 0 ? "text-red-600" : "text-ink"}`}
                      >
                        {formatCurrencyCents(r.figures.due)}
                      </span>
                      <UnitsCheck row={r} records={unitRecs.filter((u) => u.portfolioId === r.portfolioId)} units={units[r.portfolioId] ?? []} />
                    </td>
                    <td className="px-3 py-2 text-center align-top">
                      <input
                        type="checkbox"
                        aria-label={`Lock ${r.name}`}
                        checked={r.locked}
                        disabled={busy[r.portfolioId] || (!isCurrent && !r.frozen)}
                        onChange={(e) =>
                          save(r, e.target.checked ? { action: "lock", expectDue: r.figures.due } : { action: "unlock" })
                        }
                        className="h-4 w-4"
                      />
                      {r.lockedAt && (
                        <div className="mt-0.5 text-xs text-slate-500">
                          {r.lockedBy} · {shortDate(r.lockedAt)}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-center align-top">
                      <input
                        type="checkbox"
                        aria-label={`Approve ${r.name}`}
                        checked={!!r.approvedAt}
                        disabled={!canApprove || busy[r.portfolioId] || (!isCurrent && !r.frozen)}
                        onChange={(e) =>
                          save(r, e.target.checked ? { action: "approve", expectDue: r.figures.due } : { action: "unapprove" })
                        }
                        className="h-4 w-4"
                      />
                      {r.approvedAt && (
                        <div className="mt-0.5 text-xs text-slate-500">
                          {r.approvedBy} · {shortDate(r.approvedAt)}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-center align-top">
                      <input
                        type="checkbox"
                        aria-label={`Paid ${r.name}`}
                        checked={!!r.paidAt}
                        disabled={busy[r.portfolioId] || (!isCurrent && !r.frozen)}
                        onChange={(e) => save(r, { action: e.target.checked ? "paid" : "unpaid" })}
                        className="h-4 w-4"
                      />
                      {r.paidAt && (
                        <div className="mt-0.5 text-xs text-slate-500">
                          {r.paidBy} · {shortDate(r.paidAt)}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 align-top">
                      <NotesCell
                        summary={notes[r.portfolioId]}
                        onOpen={() => setNotesFor(r)}
                        ariaLabel={`Notes for ${r.name}`}
                      />
                    </td>
                  </tr>
                  {((openPay[r.portfolioId] && payments?.[r.portfolioId]) || open[r.portfolioId]) && (
                    // Payments under Owner → Reserve, bills under Unpaid bills, side by side.
                    <tr className="bg-slate-50">
                      <td colSpan={3} className="px-3 py-2 align-top">
                        {openPay[r.portfolioId] && payments?.[r.portfolioId] && (
                          <PaymentsList name={r.name} list={payments[r.portfolioId]} />
                        )}
                      </td>
                      <td colSpan={6} className="px-3 py-2 align-top">
                        {open[r.portfolioId] && <BillsList name={r.name} bills={r.bills} />}
                      </td>
                    </tr>
                  )}
                  {!collapsed[r.portfolioId] && unitBreakdown({
                    units: units[r.portfolioId] ?? [],
                    payments: payments?.[r.portfolioId] ?? [],
                    bills: r.bills,
                    reserves: isCurrent ? unitReserves : undefined,
                  }).map((u) => {
                    const stored = u.key ? unitRec(r.portfolioId, u.key) : undefined;
                    return (
                      <UnitRows
                        key={`u-${u.key || "other"}`}
                        line={u}
                        stored={stored}
                        editable={!!u.key}
                        disabled={r.locked || !!r.paidAt || !!busy[r.portfolioId]}
                        onCommit={(field, raw) => setUnitNumber(r, u, field, raw, stored?.[field] ?? null)}
                        showMoney={!!payments}
                        payOpen={!!openUnit[`pay:${r.portfolioId}:${u.key}`]}
                        billsOpen={!!openUnit[`bills:${r.portfolioId}:${u.key}`]}
                        onPay={() => toggleUnit(`pay:${r.portfolioId}:${u.key}`)}
                        onBills={() => toggleUnit(`bills:${r.portfolioId}:${u.key}`)}
                      />
                    );
                  })}
                </Fragment>
              );
            })}
            {shown.length === 0 && (
              <tr>
                <td colSpan={9} className="px-3 py-6 text-center text-slate-500">
                  {rows.length ? "No owners match." : "Nothing saved for this month."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {notesFor && (
        <NotesPanel
          api="/api/accounting/owner-draw-notes"
          rich
          imageUploadUrl="/api/accounting/note-images"
          listQuery={`portfolio=${encodeURIComponent(notesFor.portfolioId)}`}
          postKey={{ portfolioId: notesFor.portfolioId, month, name: notesFor.name }}
          heading={`Notes · Owner draws · ${monthLabel(month)}`}
          title={notesFor.name}
          placeholder="e.g. Charge next month: refrigerator repair $890"
          dialogLabel={`Notes for ${notesFor.name}`}
          onClose={() => setNotesFor(null)}
          onAdded={(note, count) =>
            setNotes((prev) => ({
              ...prev,
              [notesFor.portfolioId]: { count, latest: note.body, latestAt: note.createdAt, latestBy: note.authorName },
            }))
          }
          onChanged={(latest, count) =>
            setNotes((prev) => {
              const { [notesFor.portfolioId]: _drop, ...rest } = prev;
              void _drop;
              return latest
                ? { ...rest, [notesFor.portfolioId]: { count, latest: latest.body, latestAt: latest.createdAt, latestBy: latest.authorName } }
                : rest;
            })
          }
        />
      )}
    </div>
  );
}

function AmountInput({
  label,
  value,
  edited,
  disabled,
  onCommit,
}: {
  label: string;
  value: number;
  edited: boolean;
  disabled: boolean;
  onCommit: (raw: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      aria-label={label}
      inputMode="decimal"
      value={draft ?? fmt2(value)}
      disabled={disabled}
      onFocus={() => setDraft(fmt2(value))}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        const raw = draft ?? "";
        setDraft(null);
        if (raw !== fmt2(value)) onCommit(raw);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          setDraft(fmt2(value));
          (e.target as HTMLInputElement).blur();
        }
      }}
      className={`w-28 rounded border px-2 py-1 text-right tabular-nums disabled:bg-transparent disabled:text-slate-700 ${
        edited ? "border-amber-400 bg-amber-50" : "border-slate-200"
      }`}
    />
  );
}

const TONE = {
  green: "bg-emerald-100 text-emerald-800",
  amber: "bg-amber-100 text-amber-800",
  red: "bg-red-100 text-red-700",
  slate: "bg-slate-100 text-slate-600",
} as const;

// An owner with two or more units (e.g. a Main house and a Cottage): what each
// unit brought in and owes this month. Rentvine still pays the owner one
// distribution for all of them.
// One unit of a 2+ unit owner, as a complete row. Rentvine keeps one balance
// per owner (its payout has no unit), so the unit's balance is typed in by
// whoever does the draws; reserve and unpaid bills start from Rentvine's
// figures for that unit and can be changed. Saved per month. Lock / Approve /
// Paid stay on the owner row — Rentvine pays the owner once.
function UnitRows({
  line: u,
  stored,
  editable,
  disabled,
  onCommit,
  showMoney,
  payOpen,
  billsOpen,
  onPay,
  onBills,
}: {
  line: UnitLine;
  stored?: DrawUnitRecord;
  editable: boolean;
  disabled: boolean;
  onCommit: (field: Field, raw: string) => void;
  showMoney: boolean;
  payOpen: boolean;
  billsOpen: boolean;
  onPay: () => void;
  onBills: () => void;
}) {
  const id = u.key || "other";
  const notCleared = notClearedCount(u.payments);
  const balance = stored?.balance ?? null;
  const reserve = stored?.reserve ?? u.reserve;
  const unpaid = stored?.unpaid ?? u.bills;
  const due = balance == null ? null : round2(balance - (reserve ?? 0) - unpaid);
  const input = (field: Field, value: number | null) =>
    editable ? (
      <NullableAmountInput
        label={`${FIELD_LABEL[field]} for ${u.label}`}
        value={value}
        edited={stored?.[field] != null && field !== "balance"}
        disabled={disabled}
        onCommit={(raw) => onCommit(field, raw)}
      />
    ) : value != null ? (
      <span className="tabular-nums">{formatCurrencyCents(value)}</span>
    ) : null;
  return (
    <>
      <tr aria-label={`Unit: ${u.label}`} className="bg-white text-sm">
        <td className="py-2 pl-8 pr-3 align-top">
          <span className="text-slate-400">↳ </span>
          <span className="font-medium text-slate-700">{u.label}</span>
        </td>
        <td className="px-3 py-2 text-right align-top">
          {input("balance", balance)}
          {showMoney && u.payments.length > 0 && (
            <button
              type="button"
              onClick={onPay}
              title={notCleared ? `${notCleared} not cleared yet` : "All cleared"}
              className={`mt-0.5 block w-full text-right text-xs font-medium hover:underline ${notCleared ? "text-red-600" : "text-emerald-600"}`}
            >
              {u.payments.length} {u.payments.length === 1 ? "payment" : "payments"}
            </button>
          )}
        </td>
        <td className="px-3 py-2 text-right align-top">{input("reserve", reserve)}</td>
        <td className="px-3 py-2 text-right align-top">
          {input("unpaid", unpaid)}
          {u.billList.length > 0 && (
            <button type="button" onClick={onBills} className="mt-0.5 block w-full text-right text-xs text-brand-600 hover:underline">
              {u.billList.length} {u.billList.length === 1 ? "bill" : "bills"}
            </button>
          )}
        </td>
        <td className="px-3 py-2 text-right align-top">
          <span data-testid={`unit-due-${id}`} className={`font-semibold tabular-nums ${due != null && due < 0 ? "text-red-600" : "text-ink"}`}>
            {due == null ? "" : formatCurrencyCents(due)}
          </span>
        </td>
        <td colSpan={4} />
      </tr>
      {((payOpen && showMoney) || billsOpen) && (
        <tr className="bg-slate-50">
          <td colSpan={3} className="py-2 pl-8 pr-3 align-top">
            {payOpen && showMoney && <PaymentsList name={u.label} list={u.payments} />}
          </td>
          <td colSpan={6} className="px-3 py-2 align-top">
            {billsOpen && <BillsList name={u.label} bills={u.billList} />}
          </td>
        </tr>
      )}
    </>
  );
}

// Under the owner's Due: do the units' typed balances add up to Rentvine's?
function UnitsCheck({ row, records, units }: { row: DrawRow; records: DrawUnitRecord[]; units: DrawUnit[] }) {
  if (units.length < 2) return null;
  const ids = new Set(units.map((u) => u.id));
  const entered = records.filter((u) => ids.has(u.propertyId) && u.balance != null);
  if (entered.length === 0) return null;
  const sum = round2(entered.reduce((s, u) => s + (u.balance ?? 0), 0));
  const left = round2(row.figures.balance - sum);
  return (
    <div data-testid={`units-check-${row.portfolioId}`} className={`mt-0.5 text-xs ${left === 0 ? "text-emerald-700" : "text-amber-700"}`}>
      Units {formatCurrencyCents(sum)}
      {left === 0 ? " ✓" : ` · ${formatCurrencyCents(left)} not split`}
    </div>
  );
}

function NullableAmountInput({
  label,
  value,
  edited,
  disabled,
  onCommit,
}: {
  label: string;
  value: number | null;
  edited: boolean;
  disabled: boolean;
  onCommit: (raw: string) => void;
}) {
  const shown = value == null ? "" : fmt2(value);
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      aria-label={label}
      inputMode="decimal"
      placeholder="—"
      value={draft ?? shown}
      disabled={disabled}
      onFocus={() => setDraft(shown)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        const raw = draft ?? "";
        setDraft(null);
        if (raw !== shown) onCommit(raw);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          setDraft(shown);
          (e.target as HTMLInputElement).blur();
        }
      }}
      className={`w-28 rounded border px-2 py-1 text-right tabular-nums disabled:bg-transparent disabled:text-slate-700 ${
        edited ? "border-amber-400 bg-amber-50" : "border-slate-200"
      }`}
    />
  );
}

function BillsList({ name, bills }: { name: string; bills: DrawBill[] }) {
  return (
    <ul aria-label={`Bills for ${name}`} className="space-y-0.5 text-xs text-slate-600">
      {bills.map((b, i) => (
        <li key={`${b.billId}-${i}`} className="flex w-80 max-w-full justify-between gap-4">
          <span>{b.description}</span>
          <span className="tabular-nums">{formatCurrencyCents(b.amount)}</span>
        </li>
      ))}
    </ul>
  );
}

// The payments behind a "N payments" link: when, who, which property, how
// much, and whether it has cleared.
function PaymentsList({ name, list }: { name: string; list: DrawPayment[] }) {
  const t = paymentTotals(list);
  return (
    <div>
      <div className="mb-1 text-xs font-medium text-slate-600">
        Cleared {formatCurrencyCents(t.cleared)} · Pending {formatCurrencyCents(t.pending)}
      </div>
      <ul aria-label={`Payments for ${name}`} className="space-y-1 text-xs text-slate-600">
        {list.map((p) => {
          const st = paymentStatus(p);
          return (
            <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
              <span className="w-12 shrink-0 tabular-nums text-slate-500">{p.datePosted ? paymentDay(p.datePosted) : ""}</span>
              <span className="min-w-[8rem] flex-1">
                {p.payer ?? (p.kind === "owner" ? "Owner" : "Tenant")}
                {p.kind === "owner" && <span className="ml-1 text-slate-400">(owner contribution)</span>}
              </span>
              <span className="w-24 text-right tabular-nums">{formatCurrencyCents(p.amount)}</span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${TONE[st.tone]}`}>{st.label}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
