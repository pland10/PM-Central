"use client";

import { useEffect, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { mondayOf } from "@/lib/meetings";
import { LsTaskDialog } from "./LsTaskDialog";

function Spinner() {
  return (
    <svg className="h-3.5 w-3.5 animate-spin text-slate-400" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 0 1 8-8V0C5.4 0 0 5.4 0 12h4z" />
    </svg>
  );
}

export type MeetingRow = {
  id: string;
  label: string;
  address: string;
  active: boolean;
  tags: string;
  sortKey: string;
  note: string;
  lastNote: { date: string; body: string } | null;
  owner: string | null; // owner name(s), shown under the address
  tenants: string[]; // current tenants; none = no tenant line
  woNeeded: boolean; // "work order needed" ticked for this meeting date
};

type Filter = "all" | "active" | "inactive";
type SaveState = "saving" | "saved" | "error" | undefined;

const COLLAPSE_KEY = "pmi.meetingCollapsed";

function prettyDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

// Stable default, so "did the server send new data?" compares like with like.
const NO_PENDING: Record<string, number> = {};

export function MeetingSheet({
  header,
  date,
  dateOptions,
  rentals,
  squatterWatch,
  removed,
  canCreateLsTask = false,
  lsPending = NO_PENDING,
  loadedAt,
}: {
  header?: ReactNode;
  date: string;
  dateOptions: string[];
  rentals: MeetingRow[];
  squatterWatch: MeetingRow[];
  removed: MeetingRow[];
  canCreateLsTask?: boolean; // "+ LS task" on each house (meeting editors)
  // LS tasks per house still waiting to be added in LeadSimple (Meetings → LS tasks).
  lsPending?: Record<string, number>;
  // When the server rendered this data (ms). A copy older than a few seconds
  // came from the browser's page cache, so it's refreshed on open.
  loadedAt?: number;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const currentMonday = mondayOf(new Date());
  const [filter, setFilter] = useState<Filter>("all");
  const seed = Object.fromEntries([...rentals, ...squatterWatch].map((r) => [r.id, r.note]));
  const [notes, setNotes] = useState<Record<string, string>>(seed);
  const [lsTaskFor, setLsTaskFor] = useState<MeetingRow | null>(null);
  const [lsWaiting, setLsWaiting] = useState<Record<string, number>>(lsPending);
  const [saved, setSaved] = useState<Record<string, SaveState>>({});
  const [woNeeded, setWoNeeded] = useState<Record<string, boolean>>(
    Object.fromEntries([...rentals, ...squatterWatch].map((r) => [r.id, r.woNeeded]))
  );
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  // Fresh server data (router.refresh, or coming back to the page): take it for
  // every note you haven't touched; keep whatever you're in the middle of typing.
  const [seen, setSeen] = useState({ rentals, squatterWatch, lsPending });
  if (seen.rentals !== rentals || seen.squatterWatch !== squatterWatch || seen.lsPending !== lsPending) {
    const before = Object.fromEntries([...seen.rentals, ...seen.squatterWatch].map((r) => [r.id, r.note]));
    const rows = [...rentals, ...squatterWatch];
    setSeen({ rentals, squatterWatch, lsPending });
    setNotes((n) => {
      const out = { ...n };
      for (const r of rows) if ((n[r.id] ?? "") === (before[r.id] ?? "")) out[r.id] = r.note;
      return out;
    });
    setWoNeeded(Object.fromEntries(rows.map((r) => [r.id, r.woNeeded])));
    setLsWaiting(lsPending);
  }

  // Never show a stale copy: the browser's page cache (going back, or the app's
  // router cache) can hand back this page as it was on an earlier visit, without
  // the notes saved since. Fetch fresh data when that happens.
  useEffect(() => {
    if (loadedAt && Date.now() - loadedAt > 5_000) router.refresh();
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) router.refresh();
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
    // Once per open; loadedAt is fixed for this copy of the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(COLLAPSE_KEY);
      if (raw) setCollapsed(JSON.parse(raw));
    } catch {
      /* ignore */
    }
  }, []);

  function toggleCollapsed(key: string) {
    setCollapsed((c) => {
      const next = { ...c, [key]: !c[key] };
      try {
        localStorage.setItem(COLLAPSE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }

  const keep = (r: MeetingRow) => filter === "all" || (filter === "active" ? r.active : !r.active);

  async function saveNote(id: string) {
    if ((notes[id] ?? "") === (seed[id] ?? "")) return; // unchanged
    setSaved((s) => ({ ...s, [id]: "saving" }));
    try {
      const res = await fetch("/api/meetings/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ propertyId: id, date, body: notes[id] ?? "" }),
      });
      if (!res.ok) throw new Error();
      seed[id] = notes[id] ?? "";
      setSaved((s) => ({ ...s, [id]: "saved" }));
    } catch {
      setSaved((s) => ({ ...s, [id]: "error" }));
    }
  }

  // Tick / untick "work order needed": shows at once, saves right away, and
  // goes back if the save fails.
  async function toggleWoNeeded(id: string, needed: boolean) {
    setWoNeeded((w) => ({ ...w, [id]: needed }));
    try {
      const res = await fetch("/api/meetings/wo-needed", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ propertyId: id, date, needed }),
      });
      if (!res.ok) throw new Error();
    } catch {
      setWoNeeded((w) => ({ ...w, [id]: !needed }));
      setSaved((s) => ({ ...s, [id]: "error" }));
    }
  }

  async function setRemoved(id: string, removedFlag: boolean) {
    try {
      const res = await fetch("/api/meetings/remove", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ propertyId: id, removed: removedFlag }),
      });
      if (!res.ok) throw new Error();
      router.refresh();
    } catch {
      /* leave the row as-is; the server stays the source of truth */
    }
  }

  // Plain render helpers (NOT inner components) — a component defined inside
  // MeetingSheet would get a new identity each render and remount on every
  // keystroke, dropping textarea focus.
  const renderRow = (r: MeetingRow) => (
    <li key={r.id} className="flex flex-col gap-2 py-4 sm:flex-row sm:items-start sm:gap-4">
      <div className="sm:w-56 sm:shrink-0">
        <div className="flex items-center gap-2 text-sm font-medium text-slate-800">
          {r.label}
          {!r.active && (
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Inactive
            </span>
          )}
        </div>
        <div className="text-xs text-slate-500">{r.address}</div>
        {r.owner && <div className="text-xs text-slate-500">Owner: {r.owner}</div>}
        {r.tenants.length > 0 && (
          <div className="text-xs text-slate-500">
            {r.tenants.length === 1 ? "Tenant" : "Tenants"}: {r.tenants.join(", ")}
          </div>
        )}
        {/* Only inactive houses can be taken off the sheet. */}
        {!r.active && (
          <button type="button" onClick={() => setRemoved(r.id, true)} className="mt-1 text-[11px] text-slate-400 hover:text-red-600">
            Remove from list
          </button>
        )}
      </div>
      <div className="flex-1">
        <div className="flex items-start gap-3">
        <textarea
          aria-label={`Notes for ${r.label}`}
          value={notes[r.id] ?? ""}
          onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))}
          onBlur={() => saveNote(r.id)}
          rows={2}
          placeholder="What's going on with this house?"
          className="w-full rounded-lg border border-slate-200 p-2 text-sm text-slate-800 shadow-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
        />
        {/* Jasper's cue: a work order is needed — the details are in the note. */}
        <label className="flex shrink-0 cursor-pointer flex-col items-center gap-1 pt-1 text-[11px] font-medium text-slate-500">
          <input
            type="checkbox"
            aria-label={`Work order needed for ${r.label}`}
            checked={!!woNeeded[r.id]}
            onChange={(e) => toggleWoNeeded(r.id, e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
          />
          WO needed
        </label>
        {canCreateLsTask && (() => {
          // Stays marked until the waiting tasks are added in LeadSimple.
          const waiting = lsWaiting[r.id] ?? 0;
          return (
            <button
              type="button"
              onClick={() => setLsTaskFor(r)}
              aria-label={`LS task for ${r.label}`}
              title={
                waiting
                  ? `${waiting} LS task${waiting === 1 ? "" : "s"} waiting to be added in LeadSimple`
                  : "Create a LeadSimple ToDo Task for this house"
              }
              className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-1 text-[11px] font-medium ${
                waiting
                  ? "border-amber-400 bg-amber-100 text-amber-900 hover:bg-amber-200"
                  : "border-slate-300 bg-white text-slate-600 hover:border-brand-400 hover:text-brand-700"
              }`}
            >
              {waiting ? `✓ LS task (${waiting})` : "+ LS task"}
            </button>
          );
        })()}
        </div>
        <div className="mt-1 flex items-center justify-between text-[11px]">
          <span className="text-slate-400">
            {r.lastNote ? `Last meeting (${prettyDate(r.lastNote.date)}): ${r.lastNote.body}` : "No prior note."}
          </span>
          <span className={saved[r.id] === "error" ? "text-red-600" : "text-slate-400"}>
            {saved[r.id] === "saving" ? "Saving…" : saved[r.id] === "saved" ? "Saved" : saved[r.id] === "error" ? "Couldn't save" : ""}
          </span>
        </div>
      </div>
    </li>
  );

  const renderSection = (key: string, title: string, rows: MeetingRow[]) => {
    const shown = rows.filter(keep);
    const isCollapsed = !!collapsed[key];
    return (
      <section className="mt-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <button
          type="button"
          onClick={() => toggleCollapsed(key)}
          aria-expanded={!isCollapsed}
          className="flex w-full items-center gap-2 text-left"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            aria-hidden="true"
            className={`text-slate-400 transition-transform ${isCollapsed ? "-rotate-90" : ""}`}
          >
            <path d="M6 9l6 6 6-6" />
          </svg>
          <h2 className="text-base font-bold text-slate-900">
            {title} <span className="text-sm font-normal text-slate-400">({shown.length})</span>
          </h2>
        </button>
        {!isCollapsed &&
          (shown.length ? (
            <ul className="mt-1 divide-y divide-slate-100">{shown.map(renderRow)}</ul>
          ) : (
            <p className="mt-2 text-xs text-slate-400">No houses here.</p>
          ))}
      </section>
    );
  };

  return (
    <div>
      {/* Locked: tabs, title and the meeting-date bar stay put; the houses scroll. */}
      <div className="sticky top-0 z-20 pb-3" style={{ backgroundColor: "var(--background)" }}>
        {header}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <span className="font-medium">Meeting date</span>
            <select
              aria-label="Meeting date"
              value={date}
              disabled={isPending}
              onChange={(e) => {
                const v = e.target.value;
                startTransition(() => router.push(`/meetings?date=${v}`));
              }}
              className="rounded-lg border border-slate-200 px-2 py-1 text-sm shadow-sm focus:border-brand-500 focus:outline-none disabled:opacity-60"
            >
              {dateOptions.map((d) => (
                <option key={d} value={d}>
                  {prettyDate(d)}
                  {d === currentMonday ? " · this week" : d > currentMonday ? " · next week" : ""}
                </option>
              ))}
            </select>
            {isPending && (
              <span className="flex items-center gap-1 text-xs text-slate-400" role="status">
                <Spinner /> Loading…
              </span>
            )}
          </label>
          <div className="flex items-center gap-1 text-xs">
            {(["all", "active", "inactive"] as Filter[]).map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
                className={`rounded-md px-2.5 py-1 font-medium capitalize ${
                  filter === f ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>
      </div>

      {lsTaskFor && (
        <LsTaskDialog
          propertyId={lsTaskFor.id}
          label={lsTaskFor.label}
          note={notes[lsTaskFor.id] ?? ""}
          meetingDate={date}
          today={new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" })}
          onClose={() => setLsTaskFor(null)}
          onSaved={() => setLsWaiting((w) => ({ ...w, [lsTaskFor.id]: (w[lsTaskFor.id] ?? 0) + 1 }))}
        />
      )}
      {/* Dim while the next date loads, so the switch is obviously happening. */}
      <div className="transition-opacity" style={{ opacity: isPending ? 0.5 : 1 }} aria-busy={isPending}>
        {renderSection("rentals", "Rental Units", rentals)}
        {renderSection("squatter", "Squatter Watch", squatterWatch)}

        {removed.length > 0 && (
        <details className="mt-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <summary className="cursor-pointer text-sm font-medium text-slate-600">Removed from the list ({removed.length})</summary>
          <ul className="mt-2 divide-y divide-slate-100">
            {removed.map((r) => (
              <li key={r.id} className="flex items-center justify-between py-2 text-sm">
                <span className="text-slate-700">
                  {r.label} <span className="text-xs text-slate-400">{r.address}</span>
                </span>
                <button type="button" onClick={() => setRemoved(r.id, false)} className="text-xs font-medium text-brand-600 hover:underline">
                  Put back
                </button>
              </li>
            ))}
            </ul>
          </details>
        )}
      </div>
    </div>
  );
}
