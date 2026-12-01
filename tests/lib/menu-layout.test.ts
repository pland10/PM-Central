import { describe, expect, it } from "vitest";
import { DEFAULT_HIDDEN, DEFAULT_MENU, hideItem, reconcileMenu, unhideItem, type MenuEntry } from "@/lib/menu-layout";

const ALL = ["dashboard", "search", "invoicing", "properties", "tenants", "leases"];

describe("reconcileMenu", () => {
  it("keeps a valid saved layout as is", () => {
    const saved: MenuEntry[] = [
      { item: "invoicing" },
      { heading: "Data", items: ["properties", "tenants", "leases"] },
      { item: "dashboard" },
      { item: "search" },
    ];
    expect(reconcileMenu({ entries: saved, hidden: [] }, ALL)).toEqual({ entries: saved, hidden: [] });
  });

  it("drops unknown items and duplicates", () => {
    const saved = [{ item: "dashboard" }, { item: "nope" }, { heading: "G", items: ["dashboard", "tenants", "ghost"] }] as MenuEntry[];
    expect(reconcileMenu(saved, ["dashboard", "tenants"]).entries).toEqual([{ item: "dashboard" }, { heading: "G", items: ["tenants"] }]);
  });

  it("adds modules missing from the saved layout at the end (new features never vanish)", () => {
    expect(reconcileMenu([{ item: "search" }], ["dashboard", "search"]).entries).toEqual([{ item: "search" }, { item: "dashboard" }]);
  });

  it("drops empty groups and cleans group names", () => {
    const saved = [{ heading: "  Empty  ", items: [] }, { heading: "   ", items: ["dashboard"] }, { heading: "x".repeat(80), items: ["search"] }] as MenuEntry[];
    expect(reconcileMenu(saved, ["dashboard", "search"]).entries).toEqual([
      { heading: "Group", items: ["dashboard"] },
      { heading: "x".repeat(40), items: ["search"] },
    ]);
  });

  it("nothing saved / garbage → the default (Squatter Watch hidden, as before)", () => {
    const all = [...DEFAULT_MENU.flatMap((e) => ("item" in e ? [e.item] : e.items)), ...DEFAULT_HIDDEN];
    expect(reconcileMenu(null, all)).toEqual({ entries: DEFAULT_MENU, hidden: DEFAULT_HIDDEN });
    expect(reconcileMenu("nonsense", all)).toEqual({ entries: DEFAULT_MENU, hidden: DEFAULT_HIDDEN });
  });

  it("hidden modules stay out of the menu; hide / unhide move them", () => {
    const r = reconcileMenu({ entries: [{ item: "dashboard" }], hidden: ["search"] }, ["dashboard", "search"]);
    expect(r).toEqual({ entries: [{ item: "dashboard" }], hidden: ["search"] });
    const shown = unhideItem(r, "search");
    expect(shown).toEqual({ entries: [{ item: "dashboard" }, { item: "search" }], hidden: [] });
    expect(hideItem({ entries: [{ heading: "G", items: ["search"] }, { item: "dashboard" }], hidden: [] }, "search")).toEqual({
      entries: [{ item: "dashboard" }],
      hidden: ["search"],
    });
  });
});

import { addGroup, moveEntry, moveWithinGroup, placeItem, removeGroup, renameGroup } from "@/lib/menu-layout";

const L: MenuEntry[] = [
  { item: "dashboard" },
  { item: "search" },
  { heading: "Data", items: ["properties", "tenants"] },
];

describe("menu editing", () => {
  it("moves top-level entries up and down (stops at the ends)", () => {
    expect(moveEntry(L, 1, -1).slice(0, 2)).toEqual([{ item: "search" }, { item: "dashboard" }]);
    expect(moveEntry(L, 0, -1)).toEqual(L);
    expect(moveEntry(L, 2, 1)).toEqual(L);
  });

  it("moves an item within its group", () => {
    expect(moveWithinGroup(L, 2, 1, -1)[2]).toEqual({ heading: "Data", items: ["tenants", "properties"] });
  });

  it("puts an item into a group (end of it) or back to the top level", () => {
    const into = placeItem(L, "dashboard", "Data");
    expect(into).toEqual([{ item: "search" }, { heading: "Data", items: ["properties", "tenants", "dashboard"] }]);
    const out = placeItem(L, "tenants", null);
    expect(out).toEqual([{ item: "dashboard" }, { item: "search" }, { heading: "Data", items: ["properties"] }, { item: "tenants" }]);
  });

  it("renames, adds and removes groups (removing keeps the items, in place)", () => {
    expect(renameGroup(L, 2, "Records")[2]).toEqual({ heading: "Records", items: ["properties", "tenants"] });
    expect(addGroup(L, "Ops").at(-1)).toEqual({ heading: "Ops", items: [] });
    expect(removeGroup(L, 2)).toEqual([{ item: "dashboard" }, { item: "search" }, { item: "properties" }, { item: "tenants" }]);
  });
});
