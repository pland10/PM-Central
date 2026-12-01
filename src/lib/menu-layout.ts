// The sidebar's arrangement (Admin → Menu): top-level items and named groups,
// in order. Items are referenced by module key (src/config/features.ts); the
// icons and links stay defined in the app layout. Who sees each item is still
// decided by feature flags + Admin → Access.

export type MenuEntry = { item: string } | { heading: string; items: string[] };
// The whole arrangement: what's in the menu (in order) and what's left out of
// it (still reachable by link, e.g. Squatter Watch, which Properties covers).
export type MenuLayout = { entries: MenuEntry[]; hidden: string[] };

export const DEFAULT_MENU: MenuEntry[] = [
  { item: "dashboard" },
  { item: "search" },
  { item: "teamComms" },
  { item: "invoicing" },
  { item: "accounting" },
  { item: "calendar" },
  { item: "meetings" },
  { item: "inspections" },
  { item: "maintenance" },
  { item: "showings" },
  { heading: "Property Data", items: ["properties", "portfolios", "leases", "tenants", "workOrders", "securityDeposits"] },
  { item: "management" },
  { item: "notifications" },
];
export const DEFAULT_HIDDEN = ["squatterWatch"];

const MAX_HEADING = 40;

// Make any saved layout safe: only known modules, each once, no empty groups;
// modules neither placed nor hidden (e.g. added later) go at the end, so a new
// module never silently disappears. Accepts the stored shape { entries, hidden }
// (or a bare entries array); anything unreadable → the default.
export function reconcileMenu(saved: unknown, known: string[]): MenuLayout {
  const knownSet = new Set(known);
  let rawEntries: unknown[];
  let rawHidden: unknown[];
  if (saved && typeof saved === "object" && !Array.isArray(saved) && Array.isArray((saved as MenuLayout).entries)) {
    rawEntries = (saved as MenuLayout).entries;
    rawHidden = Array.isArray((saved as MenuLayout).hidden) ? (saved as MenuLayout).hidden : [];
  } else if (Array.isArray(saved)) {
    rawEntries = saved;
    rawHidden = [];
  } else {
    rawEntries = DEFAULT_MENU;
    rawHidden = DEFAULT_HIDDEN;
  }
  const seen = new Set<string>();
  const take = (k: unknown): string | null => {
    if (typeof k !== "string" || !knownSet.has(k) || seen.has(k)) return null;
    seen.add(k);
    return k;
  };
  const entries: MenuEntry[] = [];
  for (const e of rawEntries) {
    if (!e || typeof e !== "object") continue;
    if ("item" in e) {
      const k = take((e as { item: unknown }).item);
      if (k) entries.push({ item: k });
    } else if ("heading" in e) {
      const g = e as { heading: unknown; items: unknown };
      const items = (Array.isArray(g.items) ? g.items : []).map(take).filter((k): k is string => !!k);
      if (!items.length) continue;
      const heading = (typeof g.heading === "string" ? g.heading.trim() : "").slice(0, MAX_HEADING) || "Group";
      entries.push({ heading, items });
    }
  }
  const hidden = rawHidden.map(take).filter((k): k is string => !!k);
  for (const k of known) if (!seen.has(k)) entries.push({ item: k });
  return { entries, hidden };
}

// ── Editing helpers (Admin → Menu). Each returns a new layout. ─────────────

const isGroup = (e: MenuEntry): e is { heading: string; items: string[] } => "heading" in e;

function swap<T>(arr: T[], i: number, j: number): T[] {
  if (j < 0 || j >= arr.length) return arr;
  const out = [...arr];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

// Move a top-level entry (item or whole group) up (-1) or down (+1).
export function moveEntry(layout: MenuEntry[], index: number, dir: -1 | 1): MenuEntry[] {
  return swap(layout, index, index + dir);
}

// Move an item up/down inside its group.
export function moveWithinGroup(layout: MenuEntry[], groupIndex: number, itemIndex: number, dir: -1 | 1): MenuEntry[] {
  const g = layout[groupIndex];
  if (!g || !isGroup(g)) return layout;
  return layout.map((e, i) => (i === groupIndex ? { ...g, items: swap(g.items, itemIndex, itemIndex + dir) } : e));
}

// Take an item out of the menu entirely (it goes on the hidden list) …
export function hideItem(layout: MenuLayout, key: string): MenuLayout {
  const entries = layout.entries
    .map((e) => (isGroup(e) ? { ...e, items: e.items.filter((k) => k !== key) } : e))
    .filter((e) => (isGroup(e) ? e.items.length > 0 : e.item !== key));
  return { entries, hidden: layout.hidden.includes(key) ? layout.hidden : [...layout.hidden, key] };
}

// … or put a hidden one back, at the end of the menu.
export function unhideItem(layout: MenuLayout, key: string): MenuLayout {
  return { entries: [...layout.entries, { item: key }], hidden: layout.hidden.filter((k) => k !== key) };
}

// Put an item at the end of a group (by heading), or at the top level's end (null).
export function placeItem(layout: MenuEntry[], key: string, heading: string | null): MenuEntry[] {
  const without = layout
    .map((e) => (isGroup(e) ? { ...e, items: e.items.filter((k) => k !== key) } : e))
    .filter((e) => isGroup(e) || e.item !== key)
    // keep a group that just lost its last item only if it's the destination
    .filter((e) => !isGroup(e) || e.items.length > 0 || e.heading === heading);
  if (heading === null) return [...without, { item: key }];
  return without.map((e) => (isGroup(e) && e.heading === heading ? { ...e, items: [...e.items, key] } : e));
}

export function renameGroup(layout: MenuEntry[], groupIndex: number, heading: string): MenuEntry[] {
  return layout.map((e, i) => (i === groupIndex && isGroup(e) ? { ...e, heading } : e));
}

export function addGroup(layout: MenuEntry[], heading: string): MenuEntry[] {
  return [...layout, { heading, items: [] }];
}

// Remove a group; its items stay where the group was, as top-level items.
export function removeGroup(layout: MenuEntry[], groupIndex: number): MenuEntry[] {
  const g = layout[groupIndex];
  if (!g || !isGroup(g)) return layout;
  return [...layout.slice(0, groupIndex), ...g.items.map((item) => ({ item })), ...layout.slice(groupIndex + 1)];
}
