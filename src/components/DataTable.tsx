"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { downloadXlsx, todayStamp, type ExportCell } from "@/lib/export-excel";
import { useDataView } from "@/components/DataViewContext";

// Per-column filter config. Opt-in: a column only gets a filter control if it
// declares one. The control lives in a popover behind a funnel icon in the
// header (so the header row stays clean — no extra input boxes).
//   text   → "contains" box
//   select → option list (searchable when long)
//   date   → From / To range (value returns an ISO date string, or null)
//   number → Min / Max range
export type ColumnFilter<T> = {
  type: "text" | "select" | "date" | "number";
  value: (row: T) => string | number | null;
  options?: { value: string; label: string }[]; // select only; defaults to distinct values
};

export type Column<T> = {
  key: string;
  header: string;
  align?: "left" | "right" | "center";
  // Keep the header (and its sort arrow) on one line; the column widens to fit.
  nowrap?: boolean;
  sortable?: boolean;
  sortValue?: (row: T) => string | number;
  render: (row: T) => ReactNode;
  filter?: ColumnFilter<T>;
  // Plain cell value for the Excel export. Falls back to the filter value, then
  // the sort value, so most columns need nothing here; set it when neither is
  // the human-readable value (e.g. a column that sorts by a numeric rank).
  exportValue?: (row: T) => string | number | null;
  // Set false to leave a column out of the export (e.g. a pure action column).
  exportable?: boolean;
};

export type Facet<T> = {
  key: string;
  label: string;
  options: { value: string; label: string }[];
  match: (row: T, value: string) => boolean;
};

type SortKey = { key: string; dir: "asc" | "desc" };
type FilterVal = { q?: string; sels?: string[]; from?: string; to?: string; min?: string; max?: string };
type OpenFilter = { key: string; x: number; y: number };

function filterActive(type: ColumnFilter<unknown>["type"], v?: FilterVal): boolean {
  if (!v) return false;
  switch (type) {
    case "text":
      return !!v.q && v.q.trim() !== "";
    case "select":
      return !!v.sels && v.sels.length > 0;
    case "date":
      return !!(v.from || v.to);
    case "number":
      return (v.min ?? "") !== "" || (v.max ?? "") !== "";
  }
}

function FunnelIcon({ active }: { active: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={`h-3 w-3 ${active ? "text-brand-600" : "text-slate-300"}`}
      fill="currentColor"
      aria-hidden
    >
      <path d="M1.5 2.5h13a.5.5 0 0 1 .4.8L10 9.2V13a.5.5 0 0 1-.3.46l-3 1.2A.5.5 0 0 1 6 14.2V9.2L1.1 3.3a.5.5 0 0 1 .4-.8Z" />
    </svg>
  );
}

// Generic client-side table: text search, dropdown facet filters, per-column
// filters (in a popover), and click-to-sort headers (shift-click adds a
// secondary sort). Used by every list page so they behave the same.
export function DataTable<T>({
  rows,
  columns,
  rowKey,
  search,
  searchPlaceholder = "Search…",
  facets,
  initialSort,
  initialFacets,
  initialColumnFilters,
  exportName,
  stickyHeader = true,
  onFilteredChange,
  wide = false,
  dense = false,
  scrollBox = false,
  rowClassName,
  columnsKey,
  collapsibleFilters = false,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  // Extra classes per data row (e.g. to tint/group related rows). Appended to
  // the base row classes.
  rowClassName?: (row: T) => string | undefined;
  search?: (row: T) => string;
  searchPlaceholder?: string;
  facets?: Facet<T>[];
  initialSort?: { key: string; dir: "asc" | "desc" };
  initialFacets?: Record<string, string>;
  // Pre-set per-column filters (e.g. a drill-in link that lands with one column
  // already filtered). Keyed by column key; same shape the popover produces.
  initialColumnFilters?: Record<string, FilterVal>;
  // When set, an Export button appears that downloads the current (filtered +
  // sorted) view as an .xlsx named after this. Omit to hide the button.
  exportName?: string;
  // Keep the header row pinned while the page scrolls (wide screens). On by
  // default for all list tables; pass stickyHeader={false} to opt out.
  stickyHeader?: boolean;
  // Called with the rows currently shown (after search/filters/sort) whenever
  // they change, e.g. for a "select all shown" action.
  onFilteredChange?: (rows: T[]) => void;
  // Let the table grow wider than the page (the page then scrolls sideways,
  // header still pinned) instead of clipping columns past the edge.
  wide?: boolean;
  // Tighter cell padding, for tables with many columns.
  dense?: boolean;
  // For tables wider than the page: scroll inside their own box (capped to the
  // screen height) so the header stays pinned AND the sideways scrollbar is
  // always within reach. Costs a second scrollbar, so it's opt-in.
  scrollBox?: boolean;
  // When set, a Columns button lets each person hide columns; their choice is
  // remembered in this browser under this key (one per table).
  columnsKey?: string;
  // On phones, fold the search box and filter dropdowns behind a "Filters"
  // button so the table gets the screen. Wider screens always show them.
  collapsibleFilters?: boolean;
}) {
  const [q, setQ] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersId = useId();

  // Scroll-box mode: fit the box to the screen space below its own top edge,
  // so only the table scrolls — the page (and whatever sits above the table)
  // stays put, and the box's bottom rows + sideways scrollbar are on screen.
  // Measured with the page scrolled to the top (offset by the scroller's
  // scrollTop) and kept in 100vh terms so window resizes need no re-measure;
  // re-measured when the content above changes height. Leaves room for what's
  // below the box (its card + the page padding), so the page itself has nothing
  // left to scroll. Floor 20rem.
  const boxRef = useRef<HTMLDivElement>(null);
  const [boxMaxHeight, setBoxMaxHeight] = useState<string | null>(null);
  useLayoutEffect(() => {
    if (!scrollBox) return;
    const el = boxRef.current;
    if (!el) return;
    const scroller = el.closest("main");
    const measure = () => {
      const box = el.getBoundingClientRect();
      const top = box.top + (scroller ? scroller.scrollTop : window.scrollY);
      // Room for everything below the box: the card it sits in (padding,
      // border) and the page's bottom padding. Fixed while the box grows, so
      // measuring it at any height is fine. Falls back to the page padding.
      const page = scroller?.firstElementChild;
      const below = page ? Math.max(24, page.getBoundingClientRect().bottom - box.bottom) : 24;
      const next = `max(20rem, calc(100vh - ${Math.round(top + below)}px))`;
      setBoxMaxHeight((prev) => (prev === next ? prev : next));
    };
    measure();
    window.addEventListener("resize", measure);
    const content = scroller?.firstElementChild ?? el.parentElement;
    const ro = typeof ResizeObserver !== "undefined" && content ? new ResizeObserver(measure) : null;
    if (ro && content) ro.observe(content);
    return () => {
      window.removeEventListener("resize", measure);
      ro?.disconnect();
    };
  }, [scrollBox]);
  const [facetValues, setFacetValues] = useState<Record<string, string>>(initialFacets ?? {});
  const [colFilters, setColFilters] = useState<Record<string, FilterVal>>(initialColumnFilters ?? {});

  // Hidden columns (Columns button). Read after mount — the server render has
  // no browser storage — and saved on every change. Storage can be missing or
  // blocked (private windows), so failures just mean nothing is remembered.
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const [colsOpen, setColsOpen] = useState(false);
  const storeKey = columnsKey ? `pmc.columns.${columnsKey}` : null;
  useEffect(() => {
    if (!storeKey) return;
    try {
      const saved = JSON.parse(localStorage.getItem(storeKey) ?? "[]");
      if (Array.isArray(saved)) setHidden(new Set(saved.filter((k): k is string => typeof k === "string")));
    } catch {
      /* nothing remembered */
    }
  }, [storeKey]);
  const shownCols = useMemo(() => {
    const list = columns.filter((c) => !hidden.has(c.key));
    return list.length ? list : columns;
  }, [columns, hidden]);
  function toggleColumn(key: string) {
    const next = new Set(hidden);
    if (next.has(key)) next.delete(key);
    else {
      next.add(key);
      // A filter on a hidden column would drop rows with no visible reason.
      setColFilters((f) => {
        if (!(key in f)) return f;
        const rest = { ...f };
        delete rest[key];
        return rest;
      });
    }
    setHidden(next);
    if (storeKey) {
      try {
        localStorage.setItem(storeKey, JSON.stringify([...next]));
      } catch {
        /* not remembered */
      }
    }
  }
  const [sort, setSort] = useState<SortKey[]>(initialSort ? [initialSort] : []);
  const [open, setOpen] = useState<OpenFilter | null>(null);
  const [optSearch, setOptSearch] = useState("");
  const popRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<HTMLElement | null>(null); // the funnel button it opened from

  // Close the popover on outside click or Escape. It's fixed-position, so on
  // scroll it follows its column header instead of closing — typing a filter
  // shrinks the table, which shifts the scroll position, and closing then made
  // the box shut after every letter. It closes only once the header is off screen.
  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (popRef.current && !popRef.current.contains(e.target as Node)) setOpen(null);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(null);
    }
    function onScroll() {
      const el = anchorRef.current;
      if (!el || !el.isConnected) return setOpen(null);
      const rect = el.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > window.innerHeight) return setOpen(null);
      const x = Math.max(8, Math.min(rect.left, window.innerWidth - 248));
      const y = rect.bottom + 4;
      setOpen((o) => (o && (o.x !== x || o.y !== y) ? { ...o, x, y } : o));
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open]);

  // Distinct options for each select-filter column (unless supplied + ordered).
  const colOptions = useMemo(() => {
    const m: Record<string, { value: string; label: string }[]> = {};
    for (const c of columns) {
      if (c.filter?.type !== "select") continue;
      if (c.filter.options) {
        m[c.key] = c.filter.options;
      } else {
        const get = c.filter.value;
        const vals = Array.from(
          new Set(rows.map((r) => String(get(r) ?? "")).filter(Boolean))
        ).sort();
        m[c.key] = vals.map((v) => ({ value: v, label: v }));
      }
    }
    return m;
  }, [columns, rows]);

  const filtered = useMemo(() => {
    let r = rows;

    if (q.trim() && search) {
      const needle = q.trim().toLowerCase();
      r = r.filter((row) => search(row).toLowerCase().includes(needle));
    }

    if (facets) {
      for (const f of facets) {
        const v = facetValues[f.key];
        if (v) r = r.filter((row) => f.match(row, v));
      }
    }

    for (const c of columns) {
      if (!c.filter) continue;
      const v = colFilters[c.key];
      if (!filterActive(c.filter.type, v)) continue;
      const get = c.filter.value;
      if (c.filter.type === "text") {
        const needle = v.q!.toLowerCase();
        r = r.filter((row) => String(get(row) ?? "").toLowerCase().includes(needle));
      } else if (c.filter.type === "select") {
        const sels = v.sels!;
        r = r.filter((row) => sels.includes(String(get(row) ?? "")));
      } else if (c.filter.type === "date") {
        r = r.filter((row) => {
          const raw = get(row);
          if (!raw) return false;
          const d = String(raw).slice(0, 10);
          if (v.from && d < v.from) return false;
          if (v.to && d > v.to) return false;
          return true;
        });
      } else {
        r = r.filter((row) => {
          const num = Number(get(row) ?? 0);
          if ((v.min ?? "") !== "" && num < Number(v.min)) return false;
          if ((v.max ?? "") !== "" && num > Number(v.max)) return false;
          return true;
        });
      }
    }

    if (sort.length) {
      r = [...r].sort((a, b) => {
        for (const s of sort) {
          const col = columns.find((c) => c.key === s.key);
          if (!col?.sortValue) continue;
          const av = col.sortValue(a);
          const bv = col.sortValue(b);
          if (av < bv) return s.dir === "asc" ? -1 : 1;
          if (av > bv) return s.dir === "asc" ? 1 : -1;
        }
        return 0;
      });
    }

    return r;
  }, [rows, q, facetValues, colFilters, sort, columns, search, facets]);

  // Only report when the shown rows actually differ: `filtered` is recomputed
  // whenever a parent passes a fresh inline `search`/`columns`, and reporting
  // an equal list would re-render that parent in a loop.
  const reported = useRef<T[] | null>(null);
  useEffect(() => {
    const prev = reported.current;
    if (prev && prev.length === filtered.length && prev.every((r, i) => r === filtered[i])) return;
    reported.current = filtered;
    onFilteredChange?.(filtered);
  }, [filtered, onFilteredChange]);

  // Single click: sort by this column alone (asc → desc → off). Shift-click:
  // add/cycle this column as an additional sort key (asc → desc → remove).
  function toggleSort(key: string, additive: boolean) {
    setSort((prev) => {
      const existing = prev.find((s) => s.key === key);
      if (additive) {
        if (!existing) return [...prev, { key, dir: "asc" }];
        if (existing.dir === "asc") return prev.map((s) => (s.key === key ? { key, dir: "desc" } : s));
        return prev.filter((s) => s.key !== key);
      }
      if (!existing || prev.length > 1) return [{ key, dir: "asc" }];
      if (existing.dir === "asc") return [{ key, dir: "desc" }];
      return [];
    });
  }

  function openPopover(key: string, el: HTMLElement) {
    anchorRef.current = el;
    const rect = el.getBoundingClientRect();
    const x = Math.min(rect.left, window.innerWidth - 248);
    setOptSearch("");
    setOpen({ key, x: Math.max(8, x), y: rect.bottom + 4 });
  }

  // Export the current (filtered + sorted) view to .xlsx. Each column's cell
  // value falls back filter.value → sortValue when exportValue isn't given.
  const [exporting, setExporting] = useState(false);
  const canExport = useDataView().export; // Admin → Access: "Excel exports"
  async function handleExport() {
    if (!exportName) return;
    const cols = columns.filter((c) => c.exportable !== false);
    const headers = cols.map((c) => c.header);
    const cellOf = (c: Column<T>, row: T): ExportCell => {
      if (c.exportValue) return c.exportValue(row);
      if (c.filter) return c.filter.value(row);
      if (c.sortValue) return c.sortValue(row);
      return "";
    };
    const body = filtered.map((row) => cols.map((c) => cellOf(c, row)));
    setExporting(true);
    try {
      await downloadXlsx(`${exportName} ${todayStamp()}`, [
        { name: exportName, headers, rows: body },
      ]);
    } finally {
      setExporting(false);
    }
  }

  function setFilter(key: string, patch: FilterVal) {
    setColFilters((v) => ({ ...v, [key]: { ...v[key], ...patch } }));
  }

  function clearFilter(key: string) {
    setColFilters((v) => {
      const next = { ...v };
      delete next[key];
      return next;
    });
  }

  const activeCount =
    (q.trim() !== "" ? 1 : 0) +
    Object.values(facetValues).filter(Boolean).length +
    columns.filter((c) => c.filter && filterActive(c.filter.type, colFilters[c.key])).length;
  const filtersActive = activeCount > 0;

  function clearAll() {
    setQ("");
    setFacetValues({});
    setColFilters({});
    setOpen(null);
  }

  const openCol = open ? columns.find((c) => c.key === open.key) : null;
  const cellPad = dense ? "px-2 py-2" : "px-4 py-3";

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {collapsibleFilters && (
          <button
            type="button"
            onClick={() => setFiltersOpen((o) => !o)}
            aria-expanded={filtersOpen}
            aria-controls={filtersId}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-600 sm:hidden"
          >
            Filters{filtersActive ? ` · ${activeCount} active` : ""}
            <span aria-hidden="true"> {filtersOpen ? "▴" : "▾"}</span>
          </button>
        )}
        <div id={filtersId} className={collapsibleFilters && !filtersOpen ? "hidden sm:contents" : "contents"}>
        {search && (
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={searchPlaceholder}
            className="w-64 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm outline-none focus:border-brand-500"
          />
        )}
        {facets?.map((f) => (
          <select
            key={f.key}
            value={facetValues[f.key] ?? ""}
            onChange={(e) => setFacetValues((v) => ({ ...v, [f.key]: e.target.value }))}
            aria-label={f.label}
            className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm outline-none focus:border-brand-500"
          >
            <option value="">{f.label}: All</option>
            {f.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        ))}
        {filtersActive && (
          <>
            <span className="inline-flex items-center rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700 ring-1 ring-inset ring-brand-500/20">
              {activeCount} filter{activeCount === 1 ? "" : "s"} active
            </span>
            <button
              onClick={clearAll}
              className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-500 hover:text-slate-700"
            >
              Clear
            </button>
          </>
        )}
        </div>
        <span className="ml-auto text-xs text-slate-500">
          {filtered.length} of {rows.length}
        </span>
        {columnsKey && (
          <div className="relative">
            <button
              type="button"
              onClick={() => setColsOpen((o) => !o)}
              aria-expanded={colsOpen}
              title="Show or hide columns"
              className={`inline-flex items-center gap-1.5 rounded-md border bg-white px-2.5 py-1.5 text-sm hover:border-brand-500 hover:text-brand-600 ${
                hidden.size ? "border-brand-300 text-brand-700" : "border-slate-300 text-slate-600"
              }`}
            >
              Columns{hidden.size ? ` (${hidden.size} hidden)` : ""}
            </button>
            {colsOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setColsOpen(false)} aria-hidden="true" />
                <div className="absolute right-0 z-50 mt-1 w-56 rounded-lg border border-slate-200 bg-white p-2 text-sm shadow-lg">
                  <div className="mb-1 px-1 text-xs font-medium text-slate-500">Show columns</div>
                  <div className="max-h-72 overflow-y-auto">
                    {columns.map((c) => {
                      const on = !hidden.has(c.key);
                      const last = on && shownCols.length === 1;
                      return (
                        <label key={c.key} className="flex items-center gap-2 rounded px-1 py-1 hover:bg-slate-50">
                          <input type="checkbox" checked={on} disabled={last} onChange={() => toggleColumn(c.key)} />
                          {c.header || c.key}
                        </label>
                      );
                    })}
                  </div>
                  {hidden.size > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setHidden(new Set());
                        if (storeKey) {
                          try {
                            localStorage.removeItem(storeKey);
                          } catch {
                            /* not remembered */
                          }
                        }
                      }}
                      className="mt-1 w-full rounded px-1 py-1 text-left text-xs text-brand-600 hover:bg-slate-50"
                    >
                      Show all
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        )}
        {exportName && canExport && (
          <button
            onClick={handleExport}
            disabled={exporting || filtered.length === 0}
            title="Export the current view to Excel"
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-600 hover:border-brand-500 hover:text-brand-600 disabled:opacity-50"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <path d="M7 10l5 5 5-5" />
              <path d="M12 15V3" />
            </svg>
            {exporting ? "Exporting…" : "Export"}
          </button>
        )}
      </div>

      <div
        // No scroll box of its own: the header sticks against the page's scroll,
        // so there's only ever one scrollbar. overflow-x-clip (unlike hidden/auto)
        // doesn't create a scroll container, so `sticky` still works; below lg,
        // wide tables scroll sideways instead (header just isn't pinned there).
        className={`rounded-lg border border-slate-200 bg-white ${
          scrollBox
            ? "overflow-auto"
            : wide
              ? "w-max min-w-full"
              : `overflow-x-auto ${stickyHeader ? "lg:overflow-x-clip" : ""}`
        }`}
        // Scroll-box mode: as tall as the screen allows below the box's top (see
        // boxMaxHeight), so the box's bottom scrollbar is on screen.
        ref={boxRef}
        style={
          scrollBox ? { maxHeight: boxMaxHeight ?? "calc(100vh - var(--sticky-offset, 0px) - 2rem)" } : undefined
        }
      >
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              {shownCols.map((c) => {
                const idx = sort.findIndex((s) => s.key === c.key);
                const active = idx !== -1;
                const fActive = !!c.filter && filterActive(c.filter.type, colFilters[c.key]);
                return (
                  <th
                    key={c.key}
                    className={[
                      cellPad,
                      "font-medium",
                      c.align === "right" ? "text-right" : c.align === "center" ? "text-center" : "",
                      c.nowrap ? "whitespace-nowrap" : "",
                      // Keep the header visible while the rows scroll. The cell
                      // needs its own background + border since the <tr>'s don't
                      // paint over sticky scrolling content.
                      stickyHeader || scrollBox ? "sticky z-10 bg-slate-50 border-b border-slate-200" : "",
                    ].join(" ")}
                    // Below any pinned page header (a page sets --sticky-offset
                    // to its height); 0 otherwise. In scroll-box mode it pins to
                    // the top of its own box.
                    style={
                      scrollBox ? { top: "0px" } : stickyHeader ? { top: "var(--sticky-offset, 0px)" } : undefined
                    }
                  >
                    <span className={`inline-flex items-center gap-1 ${c.align === "right" ? "flex-row-reverse" : ""}`}>
                      <span
                        onClick={c.sortable ? (e) => toggleSort(c.key, e.shiftKey) : undefined}
                        className={c.sortable ? "cursor-pointer select-none hover:text-slate-700" : ""}
                      >
                        {c.header}
                        {c.sortable && (
                          <span className="ml-1 text-slate-400">
                            {active ? (sort[idx].dir === "asc" ? "↑" : "↓") : "↕"}
                            {active && sort.length > 1 && (
                              <span className="ml-0.5 text-[9px] align-super">{idx + 1}</span>
                            )}
                          </span>
                        )}
                      </span>
                      {c.filter && (
                        <button
                          type="button"
                          onClick={(e) => openPopover(c.key, e.currentTarget)}
                          className="rounded p-0.5 hover:bg-slate-200"
                          title="Filter"
                        >
                          <FunnelIcon active={fActive} />
                        </button>
                      )}
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 && (
              <tr>
                <td colSpan={shownCols.length} className="px-4 py-10 text-center text-slate-400">
                  No results.
                </td>
              </tr>
            )}
            {filtered.map((row) => (
              <tr
                key={rowKey(row)}
                className={`border-b border-slate-100 last:border-0 hover:bg-slate-50 ${rowClassName?.(row) ?? ""}`}
              >
                {shownCols.map((c) => (
                  <td
                    key={c.key}
                    className={`${cellPad} ${c.align === "right" ? "text-right" : c.align === "center" ? "text-center" : ""}`}
                  >
                    {c.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {open && openCol?.filter && (
        <div
          ref={popRef}
          style={{ position: "fixed", left: open.x, top: open.y, width: 240 }}
          className="z-50 rounded-lg border border-slate-200 bg-white p-2 text-sm shadow-lg"
        >
          <div className="mb-1 flex items-center justify-between px-1">
            <span className="text-xs font-medium normal-case text-slate-500">{openCol.header}</span>
            {filterActive(openCol.filter.type, colFilters[open.key]) && (
              <button
                onClick={() => clearFilter(open.key)}
                className="text-xs text-brand-600 hover:underline"
              >
                Clear
              </button>
            )}
          </div>

          {openCol.filter.type === "text" && (
            <input
              autoFocus
              value={colFilters[open.key]?.q ?? ""}
              onChange={(e) => setFilter(open.key, { q: e.target.value })}
              placeholder="Contains…"
              className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-sm outline-none focus:border-brand-500"
            />
          )}

          {openCol.filter.type === "select" &&
            (() => {
              const opts = colOptions[open.key] ?? [];
              const showSearch = opts.length > 8;
              const shown = showSearch
                ? opts.filter((o) => o.label.toLowerCase().includes(optSearch.toLowerCase()))
                : opts;
              const sels = colFilters[open.key]?.sels ?? [];
              function toggle(value: string) {
                const next = sels.includes(value)
                  ? sels.filter((s) => s !== value)
                  : [...sels, value];
                if (next.length) setFilter(open!.key, { sels: next });
                else clearFilter(open!.key);
              }
              return (
                <div>
                  {showSearch && (
                    <input
                      autoFocus
                      value={optSearch}
                      onChange={(e) => setOptSearch(e.target.value)}
                      placeholder="Find…"
                      className="mb-1 w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs outline-none focus:border-brand-500"
                    />
                  )}
                  <div className="max-h-56 overflow-auto">
                    {shown.map((o) => {
                      const on = sels.includes(o.value);
                      return (
                        <button
                          key={o.value}
                          onClick={() => toggle(o.value)}
                          className={`flex w-full items-center gap-2 rounded px-2 py-1 text-left hover:bg-slate-100 ${on ? "text-brand-700" : "text-slate-700"}`}
                        >
                          <span
                            className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border text-[9px] ${on ? "border-brand-500 bg-brand-500 text-white" : "border-slate-300"}`}
                          >
                            {on ? "✓" : ""}
                          </span>
                          <span className="truncate">{o.label}</span>
                        </button>
                      );
                    })}
                    {shown.length === 0 && (
                      <div className="px-2 py-1 text-xs text-slate-400">No matches.</div>
                    )}
                  </div>
                </div>
              );
            })()}

          {openCol.filter.type === "date" && (
            <div className="flex items-center gap-1">
              <input
                type="date"
                value={colFilters[open.key]?.from ?? ""}
                onChange={(e) => setFilter(open.key, { from: e.target.value })}
                className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-xs outline-none focus:border-brand-500"
              />
              <span className="text-xs text-slate-400">to</span>
              <input
                type="date"
                value={colFilters[open.key]?.to ?? ""}
                onChange={(e) => setFilter(open.key, { to: e.target.value })}
                className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-xs outline-none focus:border-brand-500"
              />
            </div>
          )}

          {openCol.filter.type === "number" && (
            <div className="flex items-center gap-1">
              <input
                type="number"
                value={colFilters[open.key]?.min ?? ""}
                onChange={(e) => setFilter(open.key, { min: e.target.value })}
                placeholder="Min"
                className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs outline-none focus:border-brand-500"
              />
              <span className="text-xs text-slate-400">–</span>
              <input
                type="number"
                value={colFilters[open.key]?.max ?? ""}
                onChange={(e) => setFilter(open.key, { max: e.target.value })}
                placeholder="Max"
                className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs outline-none focus:border-brand-500"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
