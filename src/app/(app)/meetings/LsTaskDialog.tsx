"use client";

import { useEffect, useState } from "react";
import { Modal } from "@/components/Modal";
import { nameMismatch } from "@/lib/ls-todo";

// Monday meeting → "+ LS task": who it's for, when it's due, P1/P2/P3, and what
// (starts as the house's meeting note). LeadSimple's API can't create manual
// tasks, so it's saved to Meetings → LS tasks, where they're created in
// LeadSimple from the browser. Remembers the last person picked on this device.
// "Save & add another" (or "Add another task" after saving) adds more for the
// same house (same or different text, one person each). With `existing`, edits a waiting task
// instead (from the LS tasks tab). Warns when the text starts with someone
// else's name ("JASPER: …").

export type EditableTask = { id: number; what: string; assigneeId: string; dueDate: string; priority: string; linkTo: string };

const USER_KEY = "pmi.lsTaskUser";
const PRIORITIES = ["P1", "P2", "P3"] as const;
const LINKS = [
  ["owner", "Owner deal"],
  ["tenant", "Tenant deal"],
  ["none", "No link"],
] as const;

function remembered(): string {
  try {
    return localStorage.getItem(USER_KEY) ?? "";
  } catch {
    return "";
  }
}

export function LsTaskDialog({
  propertyId,
  label,
  note,
  meetingDate,
  today,
  onClose,
  existing,
  onSaved,
}: {
  propertyId: string;
  label: string;
  note: string;
  meetingDate: string;
  today: string;
  onClose: () => void;
  existing?: EditableTask; // edit this waiting task instead of adding one
  onSaved?: () => void; // after an edit, or a new task added to the list
}) {
  const [users, setUsers] = useState<{ id: string; name: string }[] | null>(null);
  const [userId, setUserId] = useState(existing?.assigneeId ?? "");
  const [date, setDate] = useState(existing?.dueDate ?? today); // due the day it's created unless changed
  const [priority, setPriority] = useState<(typeof PRIORITIES)[number]>(
    (PRIORITIES as readonly string[]).includes(existing?.priority ?? "") ? (existing!.priority as (typeof PRIORITIES)[number]) : "P2"
  );
  const [what, setWhat] = useState(existing?.what ?? note);
  const [linkTo, setLinkTo] = useState<(typeof LINKS)[number][0]>(
    existing && ["owner", "tenant", "none"].includes(existing.linkTo) ? (existing.linkTo as (typeof LINKS)[number][0]) : "owner"
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  // Everything added for this house while the popup is open (person + text).
  const [added, setAdded] = useState<{ who: string; what: string }[]>([]);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const res = await fetch("/api/meetings/ls-task");
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(d.error || "Couldn't load LeadSimple people.");
        if (!live) return;
        const list: { id: string; name: string }[] = Array.isArray(d.users) ? d.users : [];
        setUsers(list);
        if (existing) return;
        const last = remembered();
        if (list.some((u) => u.id === last)) setUserId(last);
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : "Couldn't load LeadSimple people.");
      }
    })();
    return () => {
      live = false;
    };
  }, [existing]);

  const mismatch = users && userId ? nameMismatch(what, userId, users) : null;
  const suggested = mismatch ? users?.find((u) => u.id === mismatch.suggest) : undefined;

  async function create(andAnother = false) {
    if (!userId) return setError("Pick who it's for.");
    if (!what.trim()) return setError("Say what the task is.");
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/meetings/ls-task", {
        method: existing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          existing
            ? { id: existing.id, userId, date, priority, what: what.trim(), linkTo }
            : { propertyId, userId, date, priority, what: what.trim(), meetingDate, linkTo }
        ),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Couldn't save it.");
      try {
        localStorage.setItem(USER_KEY, userId);
      } catch {
        /* not remembered */
      }
      onSaved?.();
      if (existing) {
        onClose();
        return;
      }
      setAdded((a) => [...a, { who: users?.find((u) => u.id === userId)?.name ?? "Someone", what: what.trim() }]);
      if (andAnother) setUserId(""); // stay on the form for the next one
      else setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save it.");
    } finally {
      setBusy(false);
    }
  }

  const input = "w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm";
  // Another task for the same house: keep the text, date, priority and link
  // (often the same task for someone else), and pick the person again.
  function addAnother() {
    setUserId("");
    setError("");
    setSaved(false);
  }

  const addedList = (
    <ul aria-label={`Added for ${label}`} className="mt-2 list-disc space-y-0.5 pl-5 text-sm text-slate-700">
      {added.map((a, i) => (
        <li key={i}>
          <span className="font-medium">{a.who}</span>: {a.what}
        </li>
      ))}
    </ul>
  );

  if (saved) {
    return (
      <Modal
        title={added.length > 1 ? `${added.length} LeadSimple tasks saved` : "LeadSimple task saved"}
        onClose={onClose}
        footer={
          <>
            <button type="button" onClick={addAnother} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm">
              Add another task
            </button>
            <button type="button" onClick={onClose} className="rounded-md bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white">
              Done
            </button>
          </>
        }
      >
        <p>
          {added.length > 1 ? "These tasks" : "The task"} for <strong>{label}</strong> {added.length > 1 ? "are" : "is"} waiting on
          the LS tasks tab, ready to be created in LeadSimple.
        </p>
        {addedList}
        <a href="/meetings/ls-tasks" className="mt-2 inline-block text-brand-600 hover:underline">
          Go to LS tasks
        </a>
      </Modal>
    );
  }

  return (
    <Modal
      title={`${existing ? "Edit LeadSimple task" : "LeadSimple task"} · ${label}`}
      onClose={onClose}
      dismissOnBackdrop={false}
      footer={
        <>
          <button type="button" onClick={onClose} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm">
            {added.length ? "Done" : "Cancel"}
          </button>
          {!existing && (
            <button
              type="button"
              onClick={() => create(true)}
              disabled={busy || users === null}
              className="rounded-md border border-brand-600 px-3 py-1.5 text-sm font-semibold text-brand-700 disabled:opacity-50"
            >
              Save &amp; add another
            </button>
          )}
          <button
            type="button"
            onClick={() => create()}
            disabled={busy || users === null}
            className="rounded-md bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            {busy ? "Saving…" : mismatch ? "Save anyway" : existing ? "Save changes" : "Save for LeadSimple"}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        {added.length > 0 && (
          <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
            Saved so far — pick the next person, or change the text:
            {addedList}
          </div>
        )}
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-600" htmlFor="lst-what">
            What
          </label>
          <textarea id="lst-what" rows={3} value={what} onChange={(e) => setWhat(e.target.value)} className={input} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600" htmlFor="lst-user">
              For
            </label>
            <select id="lst-user" value={userId} onChange={(e) => setUserId(e.target.value)} className={input}>
              <option value="">{users === null ? "Loading…" : "Pick someone…"}</option>
              {(users ?? []).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600" htmlFor="lst-due">
              Due
            </label>
            <input id="lst-due" type="date" value={date} min={today} onChange={(e) => e.target.value && setDate(e.target.value)} className={input} />
          </div>
        </div>
        <fieldset>
          <legend className="mb-1 text-xs font-semibold text-slate-600">Priority</legend>
          <div className="flex gap-4">
            {PRIORITIES.map((p) => (
              <label key={p} className="flex items-center gap-1.5 text-sm">
                <input type="radio" name="lst-priority" value={p} checked={priority === p} onChange={() => setPriority(p)} />
                {p}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-1 text-xs font-semibold text-slate-600">Link to</legend>
          <div className="flex flex-wrap gap-4">
            {LINKS.map(([key, text]) => (
              <label key={key} className="flex items-center gap-1.5 text-sm">
                <input type="radio" name="lst-link" value={key} checked={linkTo === key} onChange={() => setLinkTo(key)} />
                {text}
              </label>
            ))}
          </div>
        </fieldset>
        <p className="text-[11px] text-slate-400">
          Saved to Meetings → LS tasks. From there it&apos;s created in LeadSimple as a manual task with this person, date and{" "}
          {priority} flag.
        </p>
        {mismatch && (
          <div role="alert" className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            The text says {mismatch.said} but it&apos;s assigned to {mismatch.picked}.
            {suggested && (
              <button
                type="button"
                onClick={() => setUserId(suggested.id)}
                className="ml-2 rounded border border-amber-400 bg-white px-2 py-0.5 font-semibold text-amber-900 hover:bg-amber-100"
              >
                Assign to {suggested.name}
              </button>
            )}
          </div>
        )}
        {error && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
      </div>
    </Modal>
  );
}
