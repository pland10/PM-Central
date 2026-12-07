"use client";

import { useState } from "react";
import { LINK_LABEL, claudeChromePrompt, type LinkTo } from "@/lib/ls-todo";
import type { QueuedTask } from "@/lib/ls-task-queue-db";
import { LsTaskDialog } from "../LsTaskDialog";

// Meetings → LS tasks: tasks from the "+ LS task" button waiting to be created
// in LeadSimple (its API can't create manual tasks). Claude in Chrome, logged
// into LeadSimple, reads this list, adds each task and clicks "Mark done".

const day = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const PRIORITY_TONE: Record<string, string> = {
  P1: "bg-red-100 text-red-700",
  P2: "bg-amber-100 text-amber-800",
  P3: "bg-slate-100 text-slate-600",
};

export function LsTasksBoard({
  pending: initialPending,
  done: initialDone,
  canEdit,
  pageUrl,
}: {
  pending: QueuedTask[];
  done: QueuedTask[];
  canEdit: boolean;
  pageUrl: string;
}) {
  const [pending, setPending] = useState(initialPending);
  const [done, setDone] = useState(initialDone);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<QueuedTask | null>(null);

  async function reload() {
    try {
      const res = await fetch("/api/meetings/ls-task?queue=1");
      const d = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(d.pending)) {
        setPending(d.pending);
        setDone(Array.isArray(d.done) ? d.done : []);
      }
    } catch {
      /* keep what's shown */
    }
  }

  async function setDoneState(t: QueuedTask, isDone: boolean) {
    setError("");
    try {
      const res = await fetch("/api/meetings/ls-task", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: t.id, done: isDone }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Couldn't save.");
      const updated: QueuedTask = d.task ?? { ...t, doneAt: isDone ? new Date().toISOString() : null };
      if (isDone) {
        setPending((p) => p.filter((x) => x.id !== t.id));
        setDone((p) => [updated, ...p.filter((x) => x.id !== t.id)]);
      } else {
        setDone((p) => p.filter((x) => x.id !== t.id));
        setPending((p) => [...p, updated]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save.");
    }
  }

  async function remove(t: QueuedTask) {
    setError("");
    try {
      const res = await fetch(`/api/meetings/ls-task?id=${t.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Couldn't remove it.");
      setPending((p) => p.filter((x) => x.id !== t.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't remove it.");
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(claudeChromePrompt(pageUrl));
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setError("Couldn't copy — select the instructions and copy them by hand.");
    }
  }

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">Create them in LeadSimple with Claude in Chrome</h2>
          <button
            type="button"
            onClick={copy}
            className="rounded-md bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-700"
          >
            {copied ? "Copied ✓" : "Copy instructions"}
          </button>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          LeadSimple&apos;s API can&apos;t create manual tasks, so they&apos;re added from your browser. Open LeadSimple in Chrome,
          open Claude in Chrome, and paste the instructions. It adds each task below as a manual task (person, due date,
          P flag, linked to the house&apos;s deal) and marks it done here.
        </p>
        <details className="mt-2">
          <summary className="cursor-pointer text-xs text-slate-500">Show the instructions</summary>
          <pre className="mt-2 whitespace-pre-wrap rounded-md bg-slate-50 p-3 text-xs text-slate-700">{claudeChromePrompt(pageUrl)}</pre>
        </details>
      </section>

      {error && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="text-base font-bold text-slate-900">
          Waiting for LeadSimple <span className="text-sm font-normal text-slate-400">({pending.length})</span>
        </h2>
        {pending.length === 0 && <p className="mt-2 text-sm text-slate-400">Nothing waiting. Use &ldquo;+ LS task&rdquo; on a house in the Monday meeting.</p>}
        <div className="mt-2 space-y-2">
          {pending.map((t) => (
            <article key={t.id} aria-label={`LS task ${t.id}`} className="rounded-lg border border-slate-200 p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1 text-sm">
                  <div className="flex items-center gap-2">
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${PRIORITY_TONE[t.priority] ?? PRIORITY_TONE.P3}`}>
                      Priority: {t.priority}
                    </span>
                    <span className="font-medium text-slate-800">{t.what}</span>
                  </div>
                  <dl className="mt-1 grid grid-cols-[auto,1fr] gap-x-3 gap-y-0.5 text-xs text-slate-600">
                    <dt className="text-slate-400">Assigned to</dt>
                    <dd>{t.assigneeName}</dd>
                    <dt className="text-slate-400">Due date</dt>
                    <dd>{day(t.dueDate)}</dd>
                    <dt className="text-slate-400">Property</dt>
                    <dd>{t.propertyAddress || t.propertyLabel}</dd>
                    <dt className="text-slate-400">Link to</dt>
                    <dd>{LINK_LABEL[(t.linkTo as LinkTo) ?? "owner"] ?? LINK_LABEL.owner}</dd>
                    <dt className="text-slate-400">Added by</dt>
                    <dd>
                      {t.createdBy}
                      {t.meetingDate ? ` · meeting of ${day(t.meetingDate)}` : ""}
                    </dd>
                  </dl>
                </div>
                {canEdit && (
                  <div className="flex shrink-0 gap-2">
                    <button
                      type="button"
                      onClick={() => setEditing(t)}
                      aria-label={`Edit: ${t.what}`}
                      className="rounded-md border border-slate-300 px-2.5 py-1 text-xs text-slate-600 hover:border-brand-400 hover:text-brand-700"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setDoneState(t, true)}
                      aria-label={`Mark done: ${t.what}`}
                      className="rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                    >
                      Mark done
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(t)}
                      aria-label={`Remove: ${t.what}`}
                      className="rounded-md border border-slate-300 px-2.5 py-1 text-xs text-slate-500 hover:text-red-600"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      </section>

      {editing && (
        <LsTaskDialog
          propertyId={editing.propertyId}
          label={editing.propertyLabel}
          note=""
          meetingDate={editing.meetingDate ?? editing.dueDate}
          today={new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" })}
          existing={editing}
          onSaved={reload}
          onClose={() => setEditing(null)}
        />
      )}

      <details className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <summary className="cursor-pointer text-sm font-medium text-slate-600">Done ({done.length})</summary>
        <ul className="mt-2 divide-y divide-slate-100">
          {done.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-2 py-2 text-sm">
              <span className="min-w-0 text-slate-600">
                <span className="font-medium">[{t.priority}]</span> {t.what}{" "}
                <span className="text-xs text-slate-400">
                  · {t.assigneeName} · {t.propertyLabel}
                  {t.doneBy ? ` · done by ${t.doneBy}` : ""}
                </span>
              </span>
              {canEdit && (
                <button type="button" onClick={() => setDoneState(t, false)} className="shrink-0 text-xs text-brand-600 hover:underline">
                  Not done
                </button>
              )}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
