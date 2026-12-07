"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Photo = { id: number; url: string | null; original_name: string | null };
type Owner = { name: string; email: string };
type Send = { kind: "office" | "owner"; sentBy: string | null; recipients: string[]; sentAt: string };

function fmtSent(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function CompleteAndSend({
  id,
  photos,
  sentAt: initialSentAt,
  ownerMessage: initialMessage,
  savedPhotoIds,
  owners = null,
  sends = [],
}: {
  id: number;
  photos: Photo[];
  sentAt: string | null;
  ownerMessage?: string | null;
  savedPhotoIds?: number[] | null;
  // The property's owners from Rentvine, or null when this person can't send to owners.
  owners?: Owner[] | null;
  sends?: Send[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // Prefill the photo selection from a saved draft, else select everything.
  const [selected, setSelected] = useState<Set<number>>(() => {
    const valid = new Set(photos.map((p) => p.id));
    if (savedPhotoIds && savedPhotoIds.length) {
      return new Set(savedPhotoIds.filter((pid) => valid.has(pid)));
    }
    return valid;
  });
  const [message, setMessage] = useState(initialMessage ?? "");
  const [busy, setBusy] = useState<"" | "save" | "send">("");
  const [error, setError] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState<string | null>(initialSentAt);
  const [target, setTarget] = useState<"office" | "owner">("office");
  const [ownerPick, setOwnerPick] = useState<Set<string>>(() => new Set((owners ?? []).map((o) => o.email)));
  const lastOwner = sends.find((x) => x.kind === "owner");

  function toggle(pid: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(pid)) next.delete(pid);
      else next.add(pid);
      return next;
    });
  }

  async function save() {
    setBusy("save");
    setError(null);
    setSavedNote(null);
    try {
      const res = await fetch(`/api/inspections/${id}/summary-draft`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ownerMessage: message, photoIds: [...selected] }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Couldn't save the draft.");
        return;
      }
      setSavedNote("Saved.");
      router.refresh();
    } finally {
      setBusy("");
    }
  }

  async function send() {
    setBusy("send");
    setError(null);
    setSavedNote(null);
    try {
      const res = await fetch(`/api/inspections/${id}/send-summary`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          photoIds: [...selected],
          ownerMessage: message,
          ...(target === "owner" ? { toOwners: [...ownerPick] } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Failed to send summary.");
        return;
      }
      setSentAt(data.sentAt || new Date().toISOString());
      setOpen(false);
      router.refresh();
    } finally {
      setBusy("");
    }
  }

  const busyAny = busy !== "";

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        onClick={() => setOpen(true)}
        className="rounded-md bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700"
      >
        {sentAt ? "Re-send summary" : "Complete & send"}
      </button>
      {sentAt && <span className="text-[11px] text-slate-400">Summary sent {fmtSent(sentAt)}</span>}
      {lastOwner && (
        <span className="text-[11px] text-slate-400" title={sends.filter((x) => x.kind === "owner").map((x) => `${fmtSent(x.sentAt)} by ${x.sentBy ?? "?"}${x.recipients.length ? ` to ${x.recipients.join(", ")}` : ""}`).join("\n")}>
          Sent to owner {fmtSent(lastOwner.sentAt)}
          {lastOwner.sentBy ? ` by ${lastOwner.sentBy.split("@")[0]}` : ""}
        </span>
      )}

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg bg-white p-5 shadow-xl">
            <h2 className="text-base font-semibold text-slate-800">Send inspection summary</h2>
            <p className="mt-1 text-sm text-slate-500">
              Emails a summary (details, checklist, notes, work items) to the inspections inbox. Add a
              message to the owner and choose which photos to attach. You can save without sending.
            </p>

            {owners !== null && (
              <div className="mt-4">
                <span className="text-xs font-medium text-slate-500">Send to</span>
                <div className="mt-1 flex gap-4 text-sm text-slate-700">
                  <label className="flex items-center gap-1.5">
                    <input type="radio" checked={target === "office"} onChange={() => setTarget("office")} />
                    Office inbox
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input type="radio" checked={target === "owner"} onChange={() => setTarget("owner")} />
                    Owner (office gets a copy)
                  </label>
                </div>
                {target === "owner" &&
                  (owners.length === 0 ? (
                    <p className="mt-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-700">
                      No owner email on file for this property in Rentvine.
                    </p>
                  ) : (
                    <div className="mt-2 space-y-1">
                      {owners.map((o) => (
                        <label key={o.email} className="flex items-center gap-2 text-sm text-slate-700">
                          <input
                            type="checkbox"
                            aria-label={`Send to ${o.name}`}
                            checked={ownerPick.has(o.email)}
                            onChange={() =>
                              setOwnerPick((prev) => {
                                const next = new Set(prev);
                                if (next.has(o.email)) next.delete(o.email);
                                else next.add(o.email);
                                return next;
                              })
                            }
                          />
                          {o.name} <span className="text-slate-400">{o.email}</span>
                        </label>
                      ))}
                      <p className="text-xs text-slate-500">The owner sees the whole summary, including the inspector&apos;s notes.</p>
                    </div>
                  ))}
              </div>
            )}

            <label className="mt-4 block">
              <span className="text-xs font-medium text-slate-500">Message to owner</span>
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={4}
                placeholder="Add a note for the owner (optional)…"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-500"
              />
            </label>

            {photos.length === 0 ? (
              <p className="mt-4 rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-500">
                No photos on this inspection — the summary will be sent without attachments.
              </p>
            ) : (
              <>
                <div className="mt-4 flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-500">
                    {selected.size} of {photos.length} photos selected
                  </span>
                  <div className="flex gap-3 text-xs font-medium text-brand-600">
                    <button onClick={() => setSelected(new Set(photos.map((p) => p.id)))}>All</button>
                    <button onClick={() => setSelected(new Set())}>None</button>
                  </div>
                </div>
                <div className="mt-2 grid max-h-64 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
                  {photos.map((p) => {
                    const on = selected.has(p.id);
                    return (
                      <button
                        key={p.id}
                        onClick={() => toggle(p.id)}
                        className={`relative aspect-square overflow-hidden rounded-md border-2 ${
                          on ? "border-brand-500" : "border-transparent opacity-60"
                        }`}
                      >
                        {p.url && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={p.url}
                            alt={p.original_name || "photo"}
                            className="h-full w-full object-cover"
                          />
                        )}
                        {on && (
                          <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-brand-600 text-[10px] text-white">
                            ✓
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {error && <div className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-600">{error}</div>}
            {savedNote && (
              <div className="mt-3 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
                {savedNote}
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setOpen(false)}
                disabled={busyAny}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Close
              </button>
              <button
                onClick={save}
                disabled={busyAny}
                className="rounded-md border border-brand-300 px-3 py-1.5 text-sm font-medium text-brand-700 hover:bg-brand-50 disabled:opacity-50"
              >
                {busy === "save" ? "Saving…" : "Save"}
              </button>
              <button
                onClick={send}
                disabled={busyAny || (target === "owner" && ownerPick.size === 0)}
                className="rounded-md bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
              >
                {busy === "send"
                  ? "Sending…"
                  : `Send${target === "owner" ? " to owner" : ""}${selected.size ? ` (${selected.size} photo${selected.size === 1 ? "" : "s"})` : ""}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
