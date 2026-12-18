"use client";

import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { StaffMember, WorkOrderNote } from "@/lib/work-order-notes";

// A notes thread in a side panel — shared by work orders (Maintenance / Work
// Orders) and bank transactions (Accounting). Adding a note never emails
// anyone; "Add note & email" sends one email to everyone ticked in "Email to".
// The API (GET ?<listQuery>, POST {...postKey, body, emailTo?}, PATCH {id,
// body}, DELETE ?id=) decides who may be emailed and who may edit.
// `rich` (Maintenance) swaps the textarea for a rich-text editor — formatting,
// links, pictures — and sends `bodyHtml` too; the server sanitizes it.

// Tiptap is only downloaded when a rich panel opens.
const RichNoteEditor = lazy(() => import("@/components/RichNoteEditor"));

const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
// An old plain-text note, as editor content.
const plainToHtml = (s: string) => s.split("\n").map((l) => `<p>${escHtml(l)}</p>`).join("");
const hasPicture = (html: string) => /<img\b/i.test(html);

function when(iso: string): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/New_York",
  });
}

export function NotesPanel({
  api,
  listQuery,
  postKey,
  heading,
  title,
  placeholder,
  dialogLabel,
  onClose,
  onAdded,
  onChanged,
  rich = false,
  imageUploadUrl,
}: {
  api: string;
  listQuery: string; // e.g. "wo=abc" / "txn=t1"
  postKey: Record<string, string>; // e.g. { woId: "abc" } / { transactionId: "t1" }
  heading: string; // small caps line, e.g. "Notes · WO #100480"
  title: string; // e.g. the issue / "$27.06 · The Home Depot"
  placeholder: string;
  dialogLabel: string;
  onClose: () => void;
  onAdded?: (note: WorkOrderNote, count: number) => void;
  // Fired after an edit or delete with the thread's new latest note (null when
  // empty) and count, so the list's Notes cell can stay in sync.
  onChanged?: (latest: WorkOrderNote | null, count: number) => void;
  rich?: boolean;
  imageUploadUrl?: string; // rich mode: where pictures upload (default: Maintenance)
}) {
  const [notes, setNotes] = useState<WorkOrderNote[] | null>(null);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [emailTo, setEmailTo] = useState<string[]>([]);
  const [mentions, setMentions] = useState<string[]>([]); // emails @mentioned in the new note
  const [body, setBody] = useState("");
  const [bodyHtml, setBodyHtml] = useState(""); // rich mode
  const [editorKey, setEditorKey] = useState(0); // bump to clear the rich editor
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [me, setMe] = useState("");
  const [canModerate, setCanModerate] = useState(false);
  const [editing, setEditing] = useState<{ id: number; text: string; html?: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${api}?${listQuery}`);
        const d = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) throw new Error(d.error || `Failed (${res.status})`);
        setNotes(d.notes ?? []);
        setStaff(d.staff ?? []);
        setEmailTo(d.assigneeEmail ? [d.assigneeEmail] : []);
        setMe(d.me ?? "");
        setCanModerate(Boolean(d.canModerate));
      } catch (e) {
        if (!cancelled) {
          setNotes([]);
          setMsg({ tone: "err", text: e instanceof Error ? e.message : "Could not load notes." });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api, listQuery]);

  // Esc closes the pane — unless something inside used it first (the @mention
  // list or the Email to list close themselves and mark the key as handled).
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) closeRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const canModify = (n: WorkOrderNote) =>
    canModerate || (!!me && !!n.authorEmail && me.toLowerCase() === n.authorEmail.toLowerCase());

  async function saveEdit() {
    if (!editing) return;
    const text = editing.text.trim();
    if (!text && !(rich && hasPicture(editing.html ?? ""))) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(api, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(rich ? { id: editing.id, body: text, bodyHtml: editing.html ?? "" } : { id: editing.id, body: text }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `Failed (${res.status})`);
      const next = (notes ?? []).map((n) => (n.id === editing.id ? (d.note as WorkOrderNote) : n));
      setNotes(next);
      setEditing(null);
      onChanged?.(next[0] ?? null, next.length);
    } catch (e) {
      setMsg({ tone: "err", text: e instanceof Error ? e.message : "Could not save the edit." });
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: number) {
    if (!window.confirm("Delete this note? This can't be undone.")) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`${api}?id=${id}`, { method: "DELETE" });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `Failed (${res.status})`);
      const next = (notes ?? []).filter((n) => n.id !== id);
      setNotes(next);
      if (editing?.id === id) setEditing(null);
      onChanged?.(next[0] ?? null, next.length);
    } catch (e) {
      setMsg({ tone: "err", text: e instanceof Error ? e.message : "Could not delete the note." });
    } finally {
      setBusy(false);
    }
  }

  async function add(withEmail: boolean) {
    const text = body.trim();
    if (!text && !(rich && hasPicture(bodyHtml))) return;
    const base = rich ? { ...postKey, body: text, bodyHtml } : { ...postKey, body: text };
    // @mentions always ride along — mentioned people get emailed on save, even
    // from the plain "Add note" button. "Add note & email" adds the picker's people.
    const payload = { ...base, ...(mentions.length ? { mentions } : {}), ...(withEmail ? { emailTo } : {}) };
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(api, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `Failed (${res.status})`);
      const next = [d.note as WorkOrderNote, ...(notes ?? [])];
      setNotes(next);
      setBody("");
      setBodyHtml("");
      setMentions([]);
      setEditorKey((k) => k + 1);
      onAdded?.(d.note, next.length);
      if (d.emailed) {
        setMsg({ tone: "ok", text: `Note added and emailed ${d.note.emailedTo ?? "them"}.` });
      } else if (d.emailError) {
        setMsg({ tone: "err", text: `Note added, but the email didn't send: ${d.emailError || "unknown error"}` });
      }
    } catch (e) {
      setMsg({ tone: "err", text: e instanceof Error ? e.message : "Could not save the note." });
    } finally {
      setBusy(false);
    }
  }

  // Names of the people @mentioned in the new note (for the "will email" hint).
  const mentionNames = mentions.map(
    (email) => staff.find((s) => s.email.toLowerCase() === email.toLowerCase())?.name ?? email
  );

  const empty = !body.trim() && !(rich && hasPicture(bodyHtml));
  const editEmpty = !!editing && !editing.text.trim() && !(rich && hasPicture(editing.html ?? ""));

  // Ctrl+Enter (Cmd+Enter on a Mac) = the Add note / Save button, when it's enabled.
  const isSubmitKey = (e: { key: string; ctrlKey: boolean; metaKey: boolean }) => e.key === "Enter" && (e.ctrlKey || e.metaKey);
  function submitNew() {
    if (!busy && !uploading && !empty) void add(false);
  }
  function submitEdit() {
    if (!busy && !uploading && !editEmpty) void saveEdit();
  }
  const btn =
    "rounded-md border px-3 py-1.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-label={dialogLabel}>
      <div className="absolute inset-0 bg-black/30" onClick={onClose} />
      <div className="relative flex h-full w-full max-w-lg flex-col bg-white font-sans shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <div>
            <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{heading}</div>
            <div className="text-sm font-semibold text-slate-800">{title}</div>
          </div>
          <button type="button" onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800">
            Close
          </button>
        </div>

        <div className="space-y-2 border-b border-slate-200 p-4">
          {rich ? (
            <>
              <div className="block text-xs font-medium text-slate-600">New note</div>
              <Suspense fallback={<p className="text-xs text-slate-400">Loading editor…</p>}>
                <RichNoteEditor
                  key={editorKey}
                  ariaLabel="New note"
                  placeholder={placeholder}
                  onBusyChange={setUploading}
                  uploadUrl={imageUploadUrl}
                  mentionStaff={staff}
                  onMentionsChange={setMentions}
                  onSubmit={submitNew}
                  onChange={(html, text) => {
                    setBodyHtml(html);
                    setBody(text);
                  }}
                />
              </Suspense>
            </>
          ) : (
            <>
              <label className="block text-xs font-medium text-slate-600" htmlFor="notes-panel-body">
                New note
              </label>
              <textarea
                id="notes-panel-body"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                onKeyDown={(e) => {
                  if (!isSubmitKey(e)) return;
                  e.preventDefault();
                  submitNew();
                }}
                rows={3}
                placeholder={placeholder}
                className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-sans text-sm focus:border-brand-500 focus:outline-none"
              />
            </>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy || uploading || empty}
              onClick={() => add(false)}
              className={`${btn} border-brand-600 bg-brand-600 text-white hover:bg-brand-700`}
            >
              Add note
            </button>
            <span className="text-xs text-slate-400">or</span>
            <button
              type="button"
              disabled={busy || uploading || empty || (emailTo.length === 0 && mentions.length === 0)}
              onClick={() => add(true)}
              className={`${btn} border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}
            >
              Add note &amp; email
            </button>
            <RecipientPicker staff={staff} value={emailTo} onChange={setEmailTo} />
            <span className="ml-auto hidden text-[11px] text-slate-400 sm:inline">Ctrl+Enter to add</span>
          </div>
          {mentionNames.length > 0 && (
            <p className="text-xs text-slate-500">
              Will email {mentionNames.join(", ")} (mentioned) when you add the note.
            </p>
          )}
          {msg && (
            <p className={`text-xs ${msg.tone === "ok" ? "text-emerald-700" : "text-red-600"}`}>{msg.text}</p>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {notes === null ? (
            <p className="text-sm text-slate-400">Loading…</p>
          ) : notes.length === 0 ? (
            <p className="text-sm text-slate-400">No notes yet.</p>
          ) : (
            <ul className="space-y-3">
              {notes.map((n) =>
                editing?.id === n.id ? (
                  <li key={n.id} className="rounded-md border border-brand-300 p-3">
                    {rich ? (
                      <Suspense fallback={<p className="text-xs text-slate-400">Loading editor…</p>}>
                        <RichNoteEditor
                          ariaLabel="Edit note"
                          initialHtml={n.bodyHtml ?? plainToHtml(n.body)}
                          onBusyChange={setUploading}
                  uploadUrl={imageUploadUrl}
                          onChange={(html, text) => setEditing({ id: n.id, text, html })}
                          onSubmit={submitEdit}
                        />
                      </Suspense>
                    ) : (
                      <textarea
                        aria-label="Edit note"
                        value={editing.text}
                        onChange={(e) => setEditing({ id: n.id, text: e.target.value })}
                        onKeyDown={(e) => {
                          if (!isSubmitKey(e)) return;
                          e.preventDefault();
                          submitEdit();
                        }}
                        rows={3}
                        className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-sans text-sm focus:border-brand-500 focus:outline-none"
                      />
                    )}
                    <div className="mt-2 flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy || uploading || editEmpty}
                        onClick={saveEdit}
                        className={`${btn} border-brand-600 bg-brand-600 text-white hover:bg-brand-700`}
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setEditing(null)}
                        className={`${btn} border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}
                      >
                        Cancel
                      </button>
                    </div>
                  </li>
                ) : (
                  <li key={n.id} className="group rounded-md border border-slate-200 p-3">
                    {n.bodyHtml ? (
                      // Sanitized on the server (src/lib/rich-text.ts). Click a picture to open it full size.
                      <div
                        className="rich-note break-words font-sans text-sm text-slate-800 [&_img]:cursor-zoom-in"
                        onClick={(e) => {
                          const t = e.target as HTMLElement;
                          if (t.tagName === "IMG") window.open((t as HTMLImageElement).src, "_blank", "noopener,noreferrer");
                        }}
                        dangerouslySetInnerHTML={{ __html: n.bodyHtml }}
                      />
                    ) : (
                      <p className="whitespace-pre-wrap break-words font-sans text-sm text-slate-800">{n.body}</p>
                    )}
                    <div className="mt-1 flex items-start justify-between gap-2">
                      <p className="text-xs text-slate-400">
                        {n.authorName || n.authorEmail} · {when(n.createdAt)}
                        {n.editedAt && <> · edited</>}
                        {n.emailedTo && <> · emailed {n.emailedTo}</>}
                      </p>
                      {canModify(n) && (
                        <div className="flex shrink-0 gap-2 text-xs">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setEditing({ id: n.id, text: n.body, html: n.bodyHtml ?? (rich ? plainToHtml(n.body) : undefined) })}
                            className="font-medium text-slate-500 hover:text-brand-600 disabled:opacity-50"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => remove(n.id)}
                            className="font-medium text-slate-500 hover:text-red-600 disabled:opacity-50"
                          >
                            Delete
                          </button>
                        </div>
                      )}
                    </div>
                  </li>
                )
              )}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

// "Email to" as a multi-select: a button that opens a checklist of the people
// the API allows. Shows the one name, or "N people".
function RecipientPicker({
  staff,
  value,
  onChange,
}: {
  staff: StaffMember[];
  value: string[];
  onChange: (v: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    // Handled here, so the notes pane's own Esc (on window) leaves itself open.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const chosen = staff.filter((s) => value.includes(s.email));
  const summary =
    value.length === 0 ? "Choose…" : value.length === 1 ? (chosen[0]?.name ?? value[0]) : `${value.length} people`;
  const toggle = (email: string) =>
    onChange(value.includes(email) ? value.filter((e) => e !== email) : [...value, email]);

  return (
    <div ref={ref} className="relative flex items-center gap-1 text-xs text-slate-600">
      <span aria-hidden="true">Email to</span>
      <button
        type="button"
        aria-label="Email to"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        title={chosen.map((s) => s.name).join(", ")}
        className="flex max-w-[11rem] items-center gap-1 rounded border border-slate-300 bg-white px-1.5 py-1 text-xs"
      >
        <span className="truncate">{summary}</span>
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div className="absolute right-0 top-full z-10 mt-1 max-h-64 w-56 overflow-auto rounded-md border border-slate-200 bg-white py-1 shadow-lg">
          {staff.length === 0 ? (
            <p className="px-2.5 py-1.5 text-slate-400">No one to email.</p>
          ) : (
            staff.map((s) => (
              <label key={s.email} className="flex cursor-pointer items-center gap-2 px-2.5 py-1.5 hover:bg-slate-50">
                <input type="checkbox" checked={value.includes(s.email)} onChange={() => toggle(s.email)} aria-label={s.name} />
                <span className="truncate text-slate-700">{s.name}</span>
              </label>
            ))
          )}
          {value.length > 0 && (
            <button
              type="button"
              onClick={() => onChange([])}
              className="mt-1 w-full border-t border-slate-100 px-2.5 pt-1.5 text-left text-slate-400 hover:text-slate-600"
            >
              Clear
            </button>
          )}
        </div>
      )}
    </div>
  );
}
