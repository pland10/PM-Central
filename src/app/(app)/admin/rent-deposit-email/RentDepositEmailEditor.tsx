"use client";

import { useState } from "react";
import type { StaffMember } from "@/lib/work-order-notes";

// Admin → Rent deposit email: tick who gets the "Rent was deposited for …"
// email when a Bank Transactions deposit is categorized Rent.
export function RentDepositEmailEditor({ staff, initial }: { staff: StaffMember[]; initial: string[] }) {
  const [picked, setPicked] = useState<string[]>(initial.map((e) => e.toLowerCase()));
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  function toggle(email: string) {
    const e = email.toLowerCase();
    setMsg(null);
    setPicked((p) => (p.includes(e) ? p.filter((x) => x !== e) : [...p, e]));
  }

  async function save() {
    setSaving(true);
    setMsg(null);
    try {
      // Keep the list in the same order as the people shown.
      const recipients = staff.map((s) => s.email.toLowerCase()).filter((e) => picked.includes(e));
      const res = await fetch("/api/admin/rent-deposit-email", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipients }),
      });
      const d = (await res.json().catch(() => ({}))) as { recipients?: string[]; error?: string };
      if (!res.ok) throw new Error(d.error || "Couldn't save.");
      setPicked(d.recipients ?? recipients);
      setMsg({ tone: "ok", text: "Saved." });
    } catch (e) {
      setMsg({ tone: "err", text: e instanceof Error ? e.message : "Couldn't save." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      {staff.length === 0 ? (
        <p className="text-sm text-slate-500">No PM Central users found to pick from.</p>
      ) : (
        <ul className="space-y-2">
          {staff.map((s) => (
            <li key={s.email}>
              <label className="flex items-center gap-2 text-sm text-slate-800">
                <input
                  type="checkbox"
                  checked={picked.includes(s.email.toLowerCase())}
                  onChange={() => toggle(s.email)}
                  className="h-4 w-4"
                />
                <span className="font-medium">{s.name}</span>
                <span className="text-slate-400">{s.email}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {picked.length === 0 && (
        <p className="mt-3 text-xs text-amber-700">Nobody is emailed right now — the note is still added to the transaction.</p>
      )}
      <div className="mt-4 flex items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="rounded-md bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
        >
          Save
        </button>
        {msg && <span className={`text-sm ${msg.tone === "ok" ? "text-emerald-700" : "text-red-600"}`}>{msg.text}</span>}
      </div>
    </div>
  );
}
