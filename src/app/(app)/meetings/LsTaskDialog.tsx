"use client";

import { useEffect, useState } from "react";
import { Modal } from "@/components/Modal";

// Monday meeting → "+ LS task": who it's for, when it's due, P1/P2/P3, and what
// (starts as the house's meeting note). LeadSimple's API can't create manual
// tasks, so it's saved to Meetings → LS tasks, where they're created in
// LeadSimple from the browser. Remembers the last person picked on this device.

const USER_KEY = "pmi.lsTaskUser";
const PRIORITIES = ["P1", "P2", "P3"] as const;
const LINKS = [
  ["owner", "Owner deal"],
  ["tenant", "Tenant deal"],
  ["none", "No link"],
] as const;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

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
}: {
  propertyId: string;
  label: string;
  note: string;
  meetingDate: string;
  today: string;
  onClose: () => void;
}) {
  const [users, setUsers] = useState<{ id: string; name: string }[] | null>(null);
  const [userId, setUserId] = useState("");
  const [date, setDate] = useState(addDays(today, 7));
  const [priority, setPriority] = useState<(typeof PRIORITIES)[number]>("P2");
  const [what, setWhat] = useState(note);
  const [linkTo, setLinkTo] = useState<(typeof LINKS)[number][0]>("owner");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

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
        const last = remembered();
        if (list.some((u) => u.id === last)) setUserId(last);
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : "Couldn't load LeadSimple people.");
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  async function create() {
    if (!userId) return setError("Pick who it's for.");
    if (!what.trim()) return setError("Say what the task is.");
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/meetings/ls-task", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ propertyId, userId, date, priority, what: what.trim(), meetingDate, linkTo }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "Couldn't save it.");
      try {
        localStorage.setItem(USER_KEY, userId);
      } catch {
        /* not remembered */
      }
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save it.");
    } finally {
      setBusy(false);
    }
  }

  const input = "w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm";
  if (saved) {
    return (
      <Modal
        title="LeadSimple task saved"
        onClose={onClose}
        footer={
          <button type="button" onClick={onClose} className="rounded-md bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white">
            Done
          </button>
        }
      >
        <p>
          The task for <strong>{label}</strong> is waiting on the LS tasks tab, ready to be created in LeadSimple.
        </p>
        <a href="/meetings/ls-tasks" className="mt-2 inline-block text-brand-600 hover:underline">
          Go to LS tasks
        </a>
      </Modal>
    );
  }

  return (
    <Modal
      title={`LeadSimple task · ${label}`}
      onClose={onClose}
      dismissOnBackdrop={false}
      footer={
        <>
          <button type="button" onClick={onClose} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm">
            Cancel
          </button>
          <button
            type="button"
            onClick={create}
            disabled={busy || users === null}
            className="rounded-md bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            {busy ? "Saving…" : "Save for LeadSimple"}
          </button>
        </>
      }
    >
      <div className="space-y-3">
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
        {error && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
      </div>
    </Modal>
  );
}
