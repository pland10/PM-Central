"use client";

import { useState } from "react";
import {
  addGroup,
  hideItem,
  moveEntry,
  moveWithinGroup,
  placeItem,
  removeGroup,
  renameGroup,
  unhideItem,
  type MenuLayout,
} from "@/lib/menu-layout";

// Admin → Menu: arrange the sidebar — order, groups, group names, and what's
// left out of the menu. Who sees each item is still decided by Admin → Access.

export type MenuItemInfo = { key: string; label: string; enabled: boolean };

const btn =
  "rounded border border-slate-200 px-1.5 py-0.5 text-xs text-slate-500 hover:border-brand-500 hover:text-brand-600 disabled:opacity-30";

export function MenuEditor({ initial, items }: { initial: MenuLayout; items: MenuItemInfo[] }) {
  const [layout, setLayout] = useState<MenuLayout>(initial);
  const [dirty, setDirty] = useState(false);
  const [newGroup, setNewGroup] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const info = new Map(items.map((i) => [i.key, i]));
  const label = (k: string) => info.get(k)?.label ?? k;
  const groups = layout.entries.flatMap((e) => ("heading" in e ? [e.heading] : []));

  const change = (next: MenuLayout) => {
    setLayout(next);
    setDirty(true);
    setStatus(null);
  };
  const setEntries = (entries: MenuLayout["entries"]) => change({ ...layout, entries });

  async function send(body: unknown, done: string) {
    setStatus("Saving…");
    const res = await fetch("/api/admin/menu", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      setStatus(j.error || `Couldn't save (HTTP ${res.status}).`);
      return false;
    }
    setDirty(false);
    setStatus(done);
    return true;
  }

  async function reset() {
    if (!window.confirm("Put the menu back to the original order and groups?")) return;
    if (await send({ reset: true }, "Reset. Reload to see the default menu.")) window.location.reload();
  }

  function ItemRow({ k, up, down, groupSelect = true }: { k: string; up?: () => void; down?: () => void; groupSelect?: boolean }) {
    const it = info.get(k);
    const current = layout.entries.find((e) => "heading" in e && e.items.includes(k));
    return (
      <li className="flex flex-wrap items-center gap-2 rounded-md bg-white px-3 py-1.5 text-sm">
        <span className="min-w-0 flex-1 text-slate-800">
          {label(k)}
          {it && !it.enabled && <span className="ml-2 text-xs text-slate-400">(off — turned off for this site)</span>}
        </span>
        <button className={btn} onClick={up} disabled={!up} aria-label={`Move ${label(k)} up`}>
          ↑
        </button>
        <button className={btn} onClick={down} disabled={!down} aria-label={`Move ${label(k)} down`}>
          ↓
        </button>
        {groupSelect && (
          <select
            aria-label={`Group for ${label(k)}`}
            value={current && "heading" in current ? current.heading : ""}
            onChange={(e) => setEntries(placeItem(layout.entries, k, e.target.value || null))}
            className="rounded border border-slate-200 px-1.5 py-0.5 text-xs"
          >
            <option value="">No group</option>
            {groups.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        )}
        <button className={btn} onClick={() => change(hideItem(layout, k))} aria-label={`Hide ${label(k)}`}>
          Hide
        </button>
      </li>
    );
  }

  const last = layout.entries.length - 1;
  return (
    <div className="max-w-2xl">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input
          value={newGroup}
          onChange={(e) => setNewGroup(e.target.value)}
          placeholder="New group name"
          maxLength={40}
          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm"
        />
        <button
          onClick={() => {
            const name = newGroup.trim();
            if (!name || groups.includes(name)) return;
            setEntries(addGroup(layout.entries, name));
            setNewGroup("");
          }}
          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50"
        >
          Add group
        </button>
        <div className="ml-auto flex items-center gap-2">
          {status && <span className="text-xs text-slate-500">{status}</span>}
          {dirty && !status && <span className="text-xs text-amber-700">Unsaved changes</span>}
          <button onClick={reset} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50">
            Reset to default
          </button>
          <button
            onClick={async () => {
              if (await send({ layout }, "Saved. Reload any page to see the new menu.")) window.location.reload();
            }}
            disabled={!dirty}
            className="rounded-md bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-40"
          >
            Save menu
          </button>
        </div>
      </div>

      <ol className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2">
        {layout.entries.map((e, i) =>
          "item" in e ? (
            <ItemRow
              key={e.item}
              k={e.item}
              up={i > 0 ? () => setEntries(moveEntry(layout.entries, i, -1)) : undefined}
              down={i < last ? () => setEntries(moveEntry(layout.entries, i, 1)) : undefined}
            />
          ) : (
            <li key={`g-${i}`} className="rounded-md border border-slate-300 bg-slate-100 p-2">
              <div className="mb-1.5 flex flex-wrap items-center gap-2">
                <input
                  value={e.heading}
                  onChange={(ev) => setEntries(renameGroup(layout.entries, i, ev.target.value))}
                  aria-label="Group name"
                  maxLength={40}
                  className="rounded border border-slate-300 px-2 py-0.5 text-xs font-semibold uppercase tracking-wide text-slate-600"
                />
                <span className="text-xs text-slate-400">group</span>
                <span className="flex-1" />
                <button className={btn} onClick={() => setEntries(moveEntry(layout.entries, i, -1))} disabled={i === 0} aria-label={`Move group ${e.heading} up`}>
                  ↑
                </button>
                <button className={btn} onClick={() => setEntries(moveEntry(layout.entries, i, 1))} disabled={i === last} aria-label={`Move group ${e.heading} down`}>
                  ↓
                </button>
                <button className={btn} onClick={() => setEntries(removeGroup(layout.entries, i))} aria-label={`Remove group ${e.heading}`}>
                  Remove group
                </button>
              </div>
              {e.items.length === 0 ? (
                <p className="px-2 py-1 text-xs text-slate-500">Empty — pick this group from an item&apos;s “No group” menu. Empty groups aren&apos;t saved.</p>
              ) : (
                <ul className="space-y-1 pl-3">
                  {e.items.map((k, j) => (
                    <ItemRow
                      key={k}
                      k={k}
                      up={j > 0 ? () => setEntries(moveWithinGroup(layout.entries, i, j, -1)) : undefined}
                      down={j < e.items.length - 1 ? () => setEntries(moveWithinGroup(layout.entries, i, j, 1)) : undefined}
                    />
                  ))}
                </ul>
              )}
            </li>
          )
        )}
      </ol>

      <section aria-label="Hidden from menu" className="mt-5">
        <h2 className="mb-1 text-sm font-semibold text-slate-700">Hidden from menu</h2>
        <p className="mb-2 text-xs text-slate-500">Not in the sidebar, but still open by link for people allowed in Admin → Access.</p>
        {layout.hidden.length === 0 ? (
          <p className="text-xs text-slate-400">Nothing hidden.</p>
        ) : (
          <ul className="space-y-1">
            {layout.hidden.map((k) => (
              <li key={k} className="flex items-center gap-2 rounded-md border border-dashed border-slate-300 px-3 py-1.5 text-sm text-slate-500">
                <span className="flex-1">{label(k)}</span>
                <button className={btn} onClick={() => change(unhideItem(layout, k))} aria-label={`Show ${label(k)}`}>
                  Show in menu
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
