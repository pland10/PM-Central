"use client";

import { useCallback, useEffect, useState } from "react";

// Admin → Resend note emails: pick a day, tick the note emails that went to
// you, and get them again with a reply-by-email address (replies land in the
// notes). Sent to you only.

type Item = { kind: string; id: number; label: string; author: string; emailedAt: string; snippet: string };
const key = (n: { kind: string; id: number }) => `${n.kind}:${n.id}`;
const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });

export function ResendNoteEmails({ today }: { today: string }) {
  const [date, setDate] = useState(today);
  const [notes, setNotes] = useState<Item[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [replyOn, setReplyOn] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async (d: string) => {
    setLoading(true);
    setError("");
    setMsg("");
    try {
      const res = await fetch(`/api/admin/resend-note-emails?date=${d}`);
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || "Couldn't load the notes.");
      const list: Item[] = Array.isArray(out.notes) ? out.notes : [];
      setNotes(list);
      setPicked(new Set(list.map(key)));
      setReplyOn(out.replyOn !== false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load the notes.");
      setNotes([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(date);
  }, [date, load]);

  const toggle = (k: string) =>
    setPicked((p) => {
      const next = new Set(p);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });

  async function send() {
    setBusy(true);
    setError("");
    setMsg("");
    try {
      const items = notes.filter((n) => picked.has(key(n))).map((n) => ({ kind: n.kind, id: n.id }));
      const res = await fetch("/api/admin/resend-note-emails", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, items }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || "Couldn't send.");
      const failed: { error: string }[] = out.failed ?? [];
      setMsg(`Sent ${out.sent} to you.${failed.length ? ` ${failed.length} didn't go: ${failed[0].error}` : ""}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't send.");
    } finally {
      setBusy(false);
    }
  }

  const count = notes.filter((n) => picked.has(key(n))).length;
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="text-sm text-slate-600" htmlFor="resend-date">
          Day
        </label>
        <input
          id="resend-date"
          type="date"
          value={date}
          max={today}
          onChange={(e) => e.target.value && setDate(e.target.value)}
          className="rounded-md border border-slate-300 px-2 py-1.5 text-sm"
        />
        {loading && <span className="text-xs text-slate-400">Loading…</span>}
        <button
          type="button"
          onClick={send}
          disabled={!replyOn || busy || count === 0}
          className="ml-auto rounded-md bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
        >
          {busy ? "Sending…" : `Send ${count} to me`}
        </button>
      </div>

      {!replyOn && (
        <p className="mb-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Reply-by-email isn&apos;t on yet — set NOTE_REPLY_DOMAIN and RESEND_WEBHOOK_SECRET in Vercel (Production) and redeploy.
        </p>
      )}
      {error && <p className="mb-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {msg && (
        <p role="status" className="mb-3 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {msg}
        </p>
      )}

      <div className="rounded-lg border border-slate-200 bg-white">
        {!loading && notes.length === 0 && <p className="px-4 py-6 text-center text-sm text-slate-500">No note emails to you that day.</p>}
        <ul className="divide-y divide-slate-100">
          {notes.map((n) => (
            <li key={key(n)} className="px-4 py-2">
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" className="mt-1" checked={picked.has(key(n))} onChange={() => toggle(key(n))} aria-label={`${n.label} from ${n.author}`} />
                <span className="min-w-0 flex-1">
                  <span className="font-medium text-slate-800">{n.label}</span>
                  <span className="ml-2 text-xs text-slate-500">
                    {n.author} · {time(n.emailedAt)}
                  </span>
                  <span className="block truncate text-xs text-slate-500">{n.snippet}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
