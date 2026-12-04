"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { DataTable, type Column, type Facet } from "@/components/DataTable";
import {
  actionRank,
  attentionReason,
  lastActivityAt,
  maintenanceKpis,
  rowStatus,
  STALLED_DAYS,
  type RowStatus,
} from "@/lib/maintenance";
import { pipelineRank, priorityRank, type WorkOrderRow } from "@/lib/work-orders";
import type { NoteSummary } from "@/lib/work-order-notes-db";
import type { StaffMember } from "@/lib/work-order-notes";
import { NotesCell } from "../work-orders/NotesCell";
import { WorkOrderNotes } from "../work-orders/WorkOrderNotes";
import { SyncingBadge } from "@/components/SyncingBadge";
import { VisitForm, WorkOrderCalendar, newDraft, type Draft } from "./WorkOrderCalendar";
import { etDateOf, etTimeOf, whenLabel, type NextVisit } from "@/lib/wo-visits";

// The new Maintenance screen (FEATURE_MAINTENANCE): KPI tiles up top, the
// full work-order list below. Layout
// follows the team's portal prototype; every number comes from synced data.

const TZ = "America/New_York";

function when(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-US", { timeZone: TZ, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

const STATUS_PILL: Record<RowStatus, string> = {
  attention: "bg-amber-100 text-amber-700",
  open: "bg-slate-100 text-slate-600",
  completed: "bg-emerald-100 text-emerald-700",
  cancelled: "bg-sky-100 text-sky-700",
};

function Pill({ className, children }: { className: string; children: React.ReactNode }) {
  return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold ${className}`}>{children}</span>;
}

function requiredAction(r: WorkOrderRow, now: number): { label: string; status: RowStatus } {
  const status = rowStatus(r, now);
  if (status === "completed") return { label: "Completed", status };
  if (status === "cancelled") return { label: "Cancelled", status };
  return { label: attentionReason(r, now)?.label ?? "No action required", status };
}

function WoNumber({ r }: { r: WorkOrderRow }) {
  const num = r.link ? (
    <a href={r.link} target="_blank" rel="noopener noreferrer" className="font-mono text-xs font-semibold text-brand-600 hover:underline" title="Open in LeadSimple">
      {r.number}
    </a>
  ) : (
    <span className="font-mono text-xs text-slate-500">{r.number}</span>
  );
  if (!r.pending) return num;
  return (
    <span className="inline-flex items-center gap-1">
      {num}
      <SyncingBadge />
    </span>
  );
}

function Property({ r }: { r: WorkOrderRow }) {
  return (
    <div className="min-w-[10rem] leading-snug">
      {r.propertyId ? (
        <Link href={`/properties/${r.propertyId}`} className="text-slate-600 hover:text-brand-600">
          {r.property}
        </Link>
      ) : (
        <span className="text-slate-600">{r.property}</span>
      )}
    </div>
  );
}

const TONES = {
  red: { card: "bg-rose-50", icon: "bg-rose-200 text-rose-700" },
  amber: { card: "bg-orange-50", icon: "bg-orange-200 text-orange-800" },
  blue: { card: "bg-sky-50", icon: "bg-sky-200 text-sky-700" },
  purple: { card: "bg-violet-50", icon: "bg-violet-200 text-violet-700" },
  green: { card: "bg-emerald-50", icon: "bg-emerald-200 text-emerald-700" },
} as const;

function Kpi({ label, value, sub, icon, tone }: { label: string; value: string; sub: string; icon: string; tone: keyof typeof TONES }) {
  const t = TONES[tone];
  return (
    <div role="group" aria-label={label} className={`flex items-center gap-3 rounded-xl border border-slate-200 p-3 shadow-sm sm:p-3.5 ${t.card}`}>
      <div className={`hidden h-11 w-11 shrink-0 place-items-center rounded-full text-lg sm:grid ${t.icon}`} aria-hidden="true">
        {icon}
      </div>
      <div className="min-w-0">
        <div className="text-2xl font-extrabold leading-none text-slate-900">{value}</div>
        <div className="mt-1 text-xs font-bold text-slate-800">{label}</div>
        <div className="mt-0.5 text-[10px] text-slate-500">{sub}</div>
      </div>
    </div>
  );
}

function Section({ title, meta, children, label }: { title: string; meta?: string; children: React.ReactNode; label?: string }) {
  return (
    <section aria-label={label ?? title} className="overflow-clip rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
        <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        {meta && <span className="text-[11px] text-slate-500">{meta}</span>}
      </div>
      {children}
    </section>
  );
}

export function MaintenanceView({
  rows,
  now,
  notes: initialNotes = {},
  staff = [],
  techs: initialTechs = {},
  actions,
  schedule,
}: {
  rows: WorkOrderRow[];
  now: number;
  notes?: Record<string, NoteSummary>; // PM-Central notes, by work order id
  staff?: StaffMember[]; // PM-Central users — who can be picked as the tech
  techs?: Record<string, StaffMember>; // in-house tech per work order id
  actions?: React.ReactNode; // header buttons, e.g. "+ New work order"
  // The Calendar tab (Admin → Access "Work order calendar"); absent = no access.
  // `next` = each work order's next visit (the Scheduled column).
  schedule?: { canEdit: boolean; staff: StaffMember[]; next?: Record<string, NextVisit> };
}) {
  const [tab, setTab] = useState<"list" | "calendar">("list");
  // Schedule straight from a work order row (opens the calendar's form).
  const [scheduling, setScheduling] = useState<Draft | null>(null);
  const [scheduled, setScheduled] = useState("");
  const [next, setNext] = useState<Record<string, NextVisit>>(schedule?.next ?? {});
  // Re-read each work order's next visit after anything on the calendar changes.
  const reloadNext = useCallback(async () => {
    try {
      const res = await fetch("/api/work-orders/visits?upcoming=1");
      const d = await res.json().catch(() => ({}));
      if (res.ok && d.next && typeof d.next === "object") setNext(d.next);
    } catch {
      /* keep what's shown */
    }
  }, []);
  const personName = (e: string) => schedule?.staff.find((s) => s.email.toLowerCase() === e)?.name || e;
  const kpis = maintenanceKpis(rows, now);
  // Notes per work order (updated in place when one is added) and the work
  // order whose notes panel is open.
  const [notes, setNotes] = useState(initialNotes);
  const [notesFor, setNotesFor] = useState<WorkOrderRow | null>(null);
  // In-house tech per work order (separate from the LeadSimple assignee).
  const [techs, setTechs] = useState(initialTechs);
  const [techError, setTechError] = useState("");
  async function assignTech(r: WorkOrderRow, email: string) {
    const before = techs[r.id];
    const tech = staff.find((s) => s.email === email);
    setTechs((prev) => {
      const next = { ...prev };
      if (tech) next[r.id] = tech;
      else delete next[r.id];
      return next;
    });
    try {
      const res = await fetch("/api/work-orders/tech", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ woId: r.id, techEmail: email || null, woNumber: r.number }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Failed (${res.status})`);
      setTechError("");
    } catch (e) {
      setTechs((prev) => {
        const next = { ...prev };
        if (before) next[r.id] = before;
        else delete next[r.id];
        return next;
      });
      setTechError(`Couldn't assign the tech on WO #${r.number}: ${e instanceof Error ? e.message : "error"}`);
    }
  }
  const techColumn = <T,>(row: (x: T) => WorkOrderRow): Column<T> => ({
    key: "tech",
    header: "Tech",
    sortable: true,
    sortValue: (x) => (techs[row(x).id]?.name ?? "~").toLowerCase(),
    filter: { type: "select", value: (x) => techs[row(x).id]?.name ?? "Unassigned" },
    exportValue: (x) => techs[row(x).id]?.name ?? "",
    render: (x) => {
      const r = row(x);
      return (
        <select
          aria-label={`tech-${r.number}`}
          value={techs[r.id]?.email ?? ""}
          onChange={(e) => assignTech(r, e.target.value)}
          className={`max-w-[9rem] rounded border px-1.5 py-1 text-xs ${
            techs[r.id] ? "border-slate-300 bg-white text-slate-700" : "border-dashed border-slate-300 bg-white text-slate-400"
          }`}
        >
          <option value="">Unassigned</option>
          {staff.map((s) => (
            <option key={s.email} value={s.email}>
              {s.name}
            </option>
          ))}
        </select>
      );
    },
  });
  const scheduleColumn = (): Column<WorkOrderRow> => ({
    key: "schedule",
    header: "Schedule",
    render: (r) => (
      <button
        type="button"
        aria-label={`Schedule WO #${r.number}`}
        title="Schedule people and a time for this work order"
        onClick={() => {
          setScheduled("");
          setScheduling(newDraft(etDateOf(new Date(now).toISOString()), r));
        }}
        className="whitespace-nowrap rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-600 hover:border-brand-400 hover:text-brand-700"
      >
        📅 Schedule
      </button>
    ),
  });
  const notesColumn = <T,>(row: (x: T) => WorkOrderRow): Column<T> => ({
    key: "notes",
    header: "Notes",
    sortable: true,
    sortValue: (x) => notes[row(x).id]?.latestAt ?? "",
    exportValue: (x) => notes[row(x).id]?.latest ?? "",
    render: (x) => <NotesCell summary={notes[row(x).id]} onOpen={() => setNotesFor(row(x))} />,
  });
  // The title + KPI tiles stay pinned on wide screens; tell the tables below
  // how tall that is so their own sticky headers pin just under it.
  const pageRef = useRef<HTMLDivElement>(null);
  const summaryRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const page = pageRef.current;
    const summary = summaryRef.current;
    if (!page || !summary || typeof ResizeObserver === "undefined") return;
    const wide = window.matchMedia("(min-width: 1024px)");
    const update = () => page.style.setProperty("--sticky-offset", wide.matches ? `${summary.offsetHeight}px` : "0px");
    const ro = new ResizeObserver(update);
    ro.observe(summary);
    wide.addEventListener("change", update);
    update();
    return () => {
      ro.disconnect();
      wide.removeEventListener("change", update);
    };
  }, []);

  const columns: Column<WorkOrderRow>[] = [
    {
      key: "number",
      header: "WO #",
      sortable: true,
      sortValue: (r) => Number(r.number) || 0,
      filter: { type: "text", value: (r) => r.number },
      render: (r) => <WoNumber r={r} />,
    },
    {
      key: "issue",
      header: "Work order",
      sortable: true,
      sortValue: (r) => r.issue.toLowerCase(),
      filter: { type: "text", value: (r) => r.issue },
      render: (r) => (
        <span className="block min-w-[11rem] max-w-[22rem] leading-snug text-slate-800">
          {r.issue}
          {r.preventive && (
            <span className="ml-1.5 inline-block rounded-full bg-teal-50 px-1.5 py-0.5 align-middle text-[10px] font-semibold uppercase tracking-wide text-teal-700 ring-1 ring-teal-200">
              Preventive
            </span>
          )}
        </span>
      ),
    },
    {
      key: "property",
      header: "Property",
      sortable: true,
      sortValue: (r) => r.property.toLowerCase(),
      filter: { type: "text", value: (r) => r.property },
      render: (r) => <Property r={r} />,
    },
    {
      key: "stage",
      header: "Stage",
      sortable: true,
      sortValue: (r) => pipelineRank(r.stage),
      filter: { type: "select", value: (r) => r.stage },
      render: (r) => <span className="block max-w-[7.5rem] leading-snug text-slate-600">{r.stage}</span>,
    },
    {
      key: "action",
      header: "Required action",
      sortable: true,
      // Flagged work orders sort to the top (most urgent first), matching the
      // old attention queue; open-but-fine, then completed/cancelled below.
      sortValue: (r) => actionRank(r, now),
      exportValue: (r) => requiredAction(r, now).label,
      render: (r) => {
        const a = requiredAction(r, now);
        return <Pill className={STATUS_PILL[a.status]}>{a.label}</Pill>;
      },
    },
    {
      key: "priority",
      header: "Priority",
      sortable: true,
      sortValue: (r) => priorityRank(r.priority),
      filter: { type: "select", value: (r) => r.priority },
      render: (r) =>
        r.priority ? (
          <Pill className={r.priority === "High" ? "bg-red-100 text-red-700" : r.priority === "Medium" ? "bg-amber-100 text-amber-700" : "bg-emerald-100 text-emerald-700"}>
            {r.priority}
          </Pill>
        ) : (
          <span className="text-slate-300">—</span>
        ),
    },
    {
      key: "vendor",
      header: "Vendor",
      sortable: true,
      sortValue: (r) => r.vendor.toLowerCase(),
      filter: { type: "select", value: (r) => r.vendor },
      render: (r) => (r.vendor ? <span className="text-slate-600">{r.vendor}</span> : <span className="text-slate-300">—</span>),
    },
    ...(schedule
      ? [
          {
            key: "scheduled",
            header: "Scheduled",
            sortable: true,
            sortValue: (r: WorkOrderRow) => next[r.id]?.startAt ?? "~",
            filter: { type: "select" as const, value: (r: WorkOrderRow) => (next[r.id] ? "Scheduled" : "Not scheduled") },
            exportValue: (r: WorkOrderRow) => (next[r.id] ? whenLabel(next[r.id].startAt) : ""),
            render: (r: WorkOrderRow) => {
              const n = next[r.id];
              if (!n) return <span className="text-slate-300">—</span>;
              const body = (
                <>
                  <div className="font-medium">{whenLabel(n.startAt)}</div>
                  <div className="text-[11px] text-slate-500">
                    {n.assignees.map(personName).join(", ")}
                    {n.more > 0 && <span className="ml-1 text-slate-400">+{n.more} more</span>}
                  </div>
                </>
              );
              // The scheduled time is a link that edits that visit; "📅 Schedule"
              // adds another (a work order can have more than one visit).
              if (!schedule?.canEdit) return <div className="whitespace-nowrap text-xs leading-snug text-slate-700">{body}</div>;
              return (
                <button
                  type="button"
                  aria-label={`Edit scheduled visit for WO #${r.number}`}
                  title="Edit this scheduled visit"
                  onClick={() => {
                    setScheduled("");
                    setScheduling({
                      id: n.id,
                      woId: r.id,
                      woNumber: r.number,
                      assignees: n.assignees,
                      date: etDateOf(n.startAt),
                      start: etTimeOf(n.startAt),
                      end: etTimeOf(n.endAt),
                      note: n.note,
                    });
                  }}
                  className="whitespace-nowrap text-left text-xs leading-snug text-brand-700 hover:underline"
                >
                  {body}
                </button>
              );
            },
          } satisfies Column<WorkOrderRow>,
        ]
      : []),
    {
      key: "lastActivity",
      header: "Last activity",
      sortable: true,
      sortValue: (r) => lastActivityAt(r) ?? "",
      exportValue: (r) => when(lastActivityAt(r)),
      render: (r) => <span className="whitespace-nowrap text-xs text-slate-500">{when(lastActivityAt(r))}</span>,
    },
    techColumn((r: WorkOrderRow) => r),
    ...(schedule?.canEdit ? [scheduleColumn()] : []),
    notesColumn((r: WorkOrderRow) => r),
  ];

  const facets: Facet<WorkOrderRow>[] = [
    {
      key: "status",
      label: "Status",
      options: [
        { value: "active", label: "Open (all)" },
        { value: "completed", label: "Completed" },
        { value: "cancelled", label: "Cancelled" },
      ],
      match: (r, v) => (v === "active" ? !r.terminal : rowStatus(r, now) === v),
    },
    {
      // Narrow to just the work orders that need action, or one specific reason.
      key: "reason",
      label: "Needs attention",
      options: [
        { value: "any", label: "Any reason" },
        { value: "chargeOwner", label: "Charge Owner in RV" },
        { value: "rvClosed", label: "Closed in Rentvine, open in LeadSimple" },
        { value: "rvOnHold", label: "On Hold in Rentvine, open in LeadSimple" },
        { value: "estimates", label: "Waiting on estimates" },
        { value: "overdue", label: "Overdue" },
        { value: "high", label: "High priority" },
        { value: "new", label: "New WO" },
        { value: "stalled", label: "Stalled" },
      ],
      match: (r, v) => {
        const reason = attentionReason(r, now);
        return v === "any" ? reason !== null : reason?.kind === v;
      },
    },
    {
      // Preventive = routine/scheduled (tune-ups, winterization); everything
      // else is a reactive repair. See src/lib/preventive.ts.
      key: "type",
      label: "Type",
      options: [
        { value: "preventive", label: "Preventive" },
        { value: "reactive", label: "Reactive" },
      ],
      match: (r, v) => (v === "preventive" ? !!r.preventive : !r.preventive),
    },
  ];

  return (
    <div ref={pageRef}>
      {/* Pinned on lg+ (title + KPIs); the negative margins let it cover the
          page padding so rows don't show around it while scrolling. */}
      <section
        ref={summaryRef}
        aria-label="Maintenance summary"
        className="z-20 -mx-6 -mt-6 px-6 pb-4 pt-6 lg:sticky lg:top-0 lg:border-b lg:border-slate-200"
        style={{ background: "var(--background)" }}
      >
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">Maintenance</h1>
            <p className="mt-1 text-sm text-slate-500">Work orders, exceptions and follow-ups — live from LeadSimple and Rentvine.</p>
          </div>
          <div className="flex items-center gap-3">
            <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-800">Preview — replaces Work Orders when ready</span>
            {actions}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
          <Kpi
            label="Open"
            value={String(kpis.open)}
            sub={`${kpis.openReactive} reactive · ${kpis.openPreventive} preventive`}
            icon="▤"
            tone="red"
          />
          <Kpi label="Stalled" value={String(kpis.stalled)} sub={`No activity > ${STALLED_DAYS} days`} icon="◷" tone="amber" />
          <Kpi
            label="Overdue"
            value={kpis.hasDueDates ? String(kpis.overdue) : "—"}
            sub={kpis.hasDueDates ? "Past due date" : "Due dates not synced yet"}
            icon="!"
            tone="blue"
          />
          <Kpi label="New WOs waiting" value={String(kpis.newWaiting)} sub="In the New WO stage" icon="✚" tone="purple" />
          <Kpi label="Completed this week" value={String(kpis.completedThisWeek)} sub="Closed in the last 7 days" icon="✓" tone="green" />
        </div>
      </section>

      {scheduled && (
        <p role="status" className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          {scheduled}
        </p>
      )}
      {techError && (
        <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{techError}</p>
      )}
      {schedule && (
        <div role="tablist" aria-label="Maintenance views" className="mt-4 flex gap-1 border-b border-slate-200">
          {(
            [
              ["list", "Work orders"],
              ["calendar", "Calendar"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={`-mb-px border-b-2 px-3 py-2 text-sm font-semibold ${
                tab === key ? "border-brand-600 text-brand-700" : "border-transparent text-slate-500 hover:text-slate-800"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {schedule && tab === "calendar" ? (
        <div className="mt-4">
          <WorkOrderCalendar rows={rows} now={now} staff={schedule.staff} canEdit={schedule.canEdit} onChanged={reloadNext} />
        </div>
      ) : (
      <div className="mt-4 grid grid-cols-1 gap-4">
        <Section title="Work Orders" meta={`${rows.length} synced`}>
          <div className="p-3">
            <DataTable
              rows={rows}
              columns={columns}
              rowKey={(r) => r.id}
              dense
              search={(r) => `${r.number} ${r.issue} ${r.property} ${r.vendor} ${r.assignee} ${r.stage}`}
              searchPlaceholder="Search work order, property, vendor…"
              exportName="Maintenance"
              columnsKey="maintenance"
              facets={facets}
              initialFacets={{ status: "active" }}
              initialSort={{ key: "number", dir: "desc" }}
              // 10 columns can overrun a desktop viewport: scroll in its own
              // box so the header stays pinned and the right-hand columns
              // (Notes) stay reachable with the sideways scrollbar on screen.
              scrollBox
            />
          </div>
        </Section>
      </div>
      )}
      {scheduling && schedule && (
        <VisitForm
          draft={scheduling}
          rows={rows}
          now={now}
          staff={schedule.staff}
          onClose={() => setScheduling(null)}
          onSaved={() => {
            setScheduled(`Scheduled WO #${scheduling.woNumber} — see the Calendar tab.`);
            setScheduling(null);
            void reloadNext();
          }}
        />
      )}
      {notesFor && (
        <WorkOrderNotes
          wo={{ id: notesFor.id, number: notesFor.number, issue: notesFor.issue }}
          onClose={() => setNotesFor(null)}
          onAdded={(note, count) =>
            setNotes((prev) => ({
              ...prev,
              [notesFor.id]: { count, latest: note.body, latestAt: note.createdAt, latestBy: note.authorName },
            }))
          }
          onChanged={(latest, count) =>
            setNotes((prev) => {
              const next = { ...prev };
              if (!latest || count === 0) delete next[notesFor.id];
              else next[notesFor.id] = { count, latest: latest.body, latestAt: latest.createdAt, latestBy: latest.authorName };
              return next;
            })
          }
        />
      )}
    </div>
  );
}
