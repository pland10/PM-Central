"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Modal } from "@/components/Modal";
import type { WorkOrderRow } from "@/lib/work-orders";
import type { StaffMember } from "@/lib/work-order-notes";
import {
  etDateOf,
  etTimeOf,
  shiftWeek,
  showVisitFor,
  timeLabel,
  weekDays,
  weekStartET,
  type Visit,
} from "@/lib/wo-visits";

// Maintenance → Calendar: the week's work order visits (a work order, the
// people going, the time slot), Monday–Sunday. Separate from the main Calendar.
// Shows open work orders plus ones closed in the last 30 days, never cancelled.
// `canEdit` (Admin → Access "Work order calendar" = Edit) adds Schedule / edit.

const dayLabel = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });
const rangeLabel = (monday: string) => {
  const days = weekDays(monday);
  const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
  return `${fmt(days[0])} – ${fmt(days[6])}`;
};

const woLabel = (r: WorkOrderRow) => `#${r.number} · ${r.property} — ${r.issue}`.slice(0, 120);

export type Draft = { id: number | null; woId: string; woNumber: string; assignees: string[]; date: string; start: string; end: string; note: string };

export function WorkOrderCalendar({
  rows,
  now,
  staff,
  canEdit,
  onChanged,
}: {
  rows: WorkOrderRow[];
  now: number;
  staff: StaffMember[]; // who can be put on a visit
  canEdit: boolean;
  onChanged?: () => void; // a visit was saved or removed
}) {
  const today = etDateOf(new Date(now).toISOString());
  const [monday, setMonday] = useState(() => weekStartET(new Date(now)));
  const [visits, setVisits] = useState<Visit[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [person, setPerson] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);

  const byId = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  const nameOf = useMemo(() => {
    const m = new Map(staff.map((s) => [s.email.toLowerCase(), s.name || s.email]));
    return (e: string) => m.get(e) ?? e;
  }, [staff]);

  const load = useCallback(async (week: string) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/work-orders/visits?from=${week}&to=${shiftWeek(week, 1)}`);
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Could not load the calendar.");
      setVisits(Array.isArray(d.visits) ? d.visits : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the calendar.");
      setVisits([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(monday);
  }, [monday, load]);

  const shown = visits.filter(
    (v) => showVisitFor(byId.get(v.woId) ?? null, now) && (!person || v.assignees.includes(person))
  );
  const days = weekDays(monday);

  const openNew = (date: string) => setDraft(newDraft(date, undefined, person ? [person] : []));
  const openEdit = (v: Visit) =>
    setDraft({
      id: v.id,
      woId: v.woId,
      woNumber: v.woNumber,
      assignees: v.assignees,
      date: etDateOf(v.startAt),
      start: etTimeOf(v.startAt),
      end: etTimeOf(v.endAt),
      note: v.note,
    });

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setMonday((m) => shiftWeek(m, -1))}
          aria-label="Previous week"
          className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-600 hover:bg-slate-50"
        >
          ‹
        </button>
        <button
          type="button"
          onClick={() => setMonday(weekStartET(new Date(now)))}
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50"
        >
          This week
        </button>
        <button
          type="button"
          onClick={() => setMonday((m) => shiftWeek(m, 1))}
          aria-label="Next week"
          className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-600 hover:bg-slate-50"
        >
          ›
        </button>
        <span className="ml-1 text-sm font-semibold text-slate-800">{rangeLabel(monday)}</span>
        {loading && <span className="text-xs text-slate-400">Loading…</span>}
        <div className="ml-auto flex items-center gap-2">
          <select
            aria-label="Person"
            value={person}
            onChange={(e) => setPerson(e.target.value)}
            className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-sm text-slate-700"
          >
            <option value="">Everyone</option>
            {staff.map((s) => (
              <option key={s.email} value={s.email.toLowerCase()}>
                {s.name || s.email}
              </option>
            ))}
          </select>
          {canEdit && (
            <button
              type="button"
              onClick={() => openNew(days.includes(today) ? today : days[0])}
              className="rounded-md bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-700"
            >
              + Schedule
            </button>
          )}
        </div>
      </div>

      {error && <p className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}

      <div className="grid grid-cols-1 gap-2 lg:grid-cols-7">
        {days.map((d) => {
          const list = shown.filter((v) => etDateOf(v.startAt) === d).sort((a, b) => a.startAt.localeCompare(b.startAt));
          const label = dayLabel(d);
          return (
            <section
              key={d}
              aria-label={label}
              className={`min-h-[6rem] rounded-lg border bg-white p-2 ${d === today ? "border-brand-400 ring-1 ring-brand-200" : "border-slate-200"}`}
            >
              <div className="mb-2 flex items-center justify-between">
                <h3 className={`text-xs font-semibold ${d === today ? "text-brand-700" : "text-slate-600"}`}>{label}</h3>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => openNew(d)}
                    aria-label={`Add on ${label}`}
                    className="rounded px-1 text-sm leading-none text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  >
                    +
                  </button>
                )}
              </div>
              {list.length === 0 && <p className="text-[11px] text-slate-300">—</p>}
              <ul className="space-y-1.5">
                {list.map((v) => (
                  <li key={v.id}>
                    <VisitCard v={v} wo={byId.get(v.woId)} nameOf={nameOf} onEdit={canEdit ? () => openEdit(v) : undefined} />
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>

      {draft && (
        <VisitForm
          draft={draft}
          rows={rows}
          now={now}
          staff={staff}
          onClose={() => setDraft(null)}
          onSaved={() => {
            setDraft(null);
            void load(monday);
            onChanged?.();
          }}
        />
      )}
    </div>
  );
}

function VisitCard({
  v,
  wo,
  nameOf,
  onEdit,
}: {
  v: Visit;
  wo: WorkOrderRow | undefined;
  nameOf: (e: string) => string;
  onEdit?: () => void;
}) {
  const closed = wo?.terminal;
  const body = (
    <>
      <div className="flex items-center justify-between gap-1">
        <span className="text-[11px] font-semibold text-slate-800">
          {timeLabel(v.startAt)} – {timeLabel(v.endAt)}
        </span>
        {closed && <span className="rounded-full bg-emerald-100 px-1.5 text-[9px] font-bold text-emerald-700">Done</span>}
      </div>
      <div className="mt-0.5 text-[11px] leading-snug text-slate-700">
        <span className="font-mono text-brand-600">#{wo?.number ?? v.woNumber}</span> {wo?.issue ?? ""}
      </div>
      {wo?.property && <div className="text-[10px] leading-snug text-slate-500">{wo.property}</div>}
      <div className="mt-1 flex flex-wrap gap-1">
        {v.assignees.map((e) => (
          <span key={e} className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[10px] font-medium text-sky-800">
            {nameOf(e)}
          </span>
        ))}
      </div>
      {v.note && <div className="mt-1 text-[10px] italic leading-snug text-slate-500">{v.note}</div>}
    </>
  );
  const cls = `block w-full rounded-md border border-slate-200 p-1.5 text-left ${closed ? "bg-slate-50 opacity-75" : "bg-sky-50/40"}`;
  if (!onEdit) return <div className={cls}>{body}</div>;
  return (
    <button type="button" onClick={onEdit} aria-label={`Edit visit #${wo?.number ?? v.woNumber}`} className={`${cls} hover:border-brand-300`}>
      {body}
    </button>
  );
}

// A blank schedule form, optionally for one work order (the Work orders tab's
// Schedule button).
export function newDraft(date: string, wo?: WorkOrderRow, assignees: string[] = []): Draft {
  return { id: null, woId: wo?.id ?? "", woNumber: wo?.number ?? "", assignees, date, start: "09:00", end: "10:00", note: "" };
}

export function VisitForm({
  draft: initial,
  rows,
  now,
  staff,
  onClose,
  onSaved,
}: {
  draft: Draft;
  rows: WorkOrderRow[];
  now: number;
  staff: StaffMember[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [d, setD] = useState(initial);
  const [find, setFind] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmRemove, setConfirmRemove] = useState(false);

  // Work orders that can be scheduled: open + recently closed, newest first.
  const choices = useMemo(() => {
    const list = rows
      .filter((r) => showVisitFor(r, now))
      .sort((a, b) => (Number(b.number) || 0) - (Number(a.number) || 0));
    const q = find.trim().toLowerCase();
    const hits = q ? list.filter((r) => woLabel(r).toLowerCase().includes(q)) : list;
    // Keep the current pick visible even when the search hides it.
    const cur = rows.find((r) => r.id === d.woId);
    return cur && !hits.includes(cur) ? [cur, ...hits] : hits;
  }, [rows, now, find, d.woId]);
  const missing = d.woId && !rows.some((r) => r.id === d.woId);

  const toggle = (email: string) =>
    setD((x) => ({ ...x, assignees: x.assignees.includes(email) ? x.assignees.filter((e) => e !== email) : [...x.assignees, email] }));

  async function save() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/work-orders/visits", {
        method: d.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: d.id ?? undefined, woId: d.woId, woNumber: d.woNumber, assignees: d.assignees, date: d.date, start: d.start, end: d.end, note: d.note }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || "Could not save.");
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/work-orders/visits?id=${d.id}`, { method: "DELETE" });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || "Could not remove.");
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not remove.");
      setBusy(false);
    }
  }

  const input = "w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm";
  const footer = confirmRemove ? (
    <>
      <button type="button" onClick={() => setConfirmRemove(false)} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm">
        Keep it
      </button>
      <button type="button" disabled={busy} onClick={remove} className="rounded-md bg-red-600 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">
        Yes, remove
      </button>
    </>
  ) : (
    <>
      {d.id && (
        <button type="button" onClick={() => setConfirmRemove(true)} className="mr-auto rounded-md px-3 py-1.5 text-sm text-red-600 hover:bg-red-50">
          Remove
        </button>
      )}
      <button type="button" onClick={onClose} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm">
        Cancel
      </button>
      <button type="button" disabled={busy} onClick={save} className="rounded-md bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">
        Save
      </button>
    </>
  );

  return (
    <Modal title={d.id ? "Edit visit" : "Schedule a work order"} onClose={onClose} footer={footer} dismissOnBackdrop={false}>
      <div className="space-y-3">
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-600" htmlFor="wov-wo">
            Work order
          </label>
          <input
            aria-label="Find work order"
            placeholder="Find by number, property or issue…"
            value={find}
            onChange={(e) => setFind(e.target.value)}
            className={`${input} mb-1`}
          />
          <select
            id="wov-wo"
            value={d.woId}
            onChange={(e) => {
              const r = rows.find((x) => x.id === e.target.value);
              setD((x) => ({ ...x, woId: e.target.value, woNumber: r?.number ?? "" }));
            }}
            className={input}
          >
            <option value="">Pick a work order…</option>
            {missing && <option value={d.woId}>#{d.woNumber}</option>}
            {choices.map((r) => (
              <option key={r.id} value={r.id}>
                {woLabel(r)}
              </option>
            ))}
          </select>
        </div>

        <fieldset>
          <legend className="mb-1 text-xs font-semibold text-slate-600">People</legend>
          {staff.length === 0 && <p className="text-xs text-slate-400">No one to pick — add users in Supabase.</p>}
          <div className="grid max-h-40 grid-cols-2 gap-1 overflow-y-auto">
            {staff.map((s) => {
              const e = s.email.toLowerCase();
              return (
                <label key={e} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={d.assignees.includes(e)} onChange={() => toggle(e)} />
                  {s.name || s.email}
                </label>
              );
            })}
          </div>
        </fieldset>

        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600" htmlFor="wov-date">
              Date
            </label>
            <input id="wov-date" type="date" value={d.date} onChange={(e) => setD((x) => ({ ...x, date: e.target.value }))} className={input} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600" htmlFor="wov-start">
              Start
            </label>
            <input id="wov-start" type="time" step={900} value={d.start} onChange={(e) => setD((x) => ({ ...x, start: e.target.value }))} className={input} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600" htmlFor="wov-end">
              End
            </label>
            <input id="wov-end" type="time" step={900} value={d.end} onChange={(e) => setD((x) => ({ ...x, end: e.target.value }))} className={input} />
          </div>
        </div>
        <p className="-mt-1 text-[11px] text-slate-400">New York time.</p>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-600" htmlFor="wov-note">
            Note (optional)
          </label>
          <textarea id="wov-note" rows={2} maxLength={1000} value={d.note} onChange={(e) => setD((x) => ({ ...x, note: e.target.value }))} className={input} />
        </div>

        {error && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
      </div>
    </Modal>
  );
}
