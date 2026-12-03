import { describe, expect, it } from "vitest";
import { CATALOG, STARTER_ROLES } from "@/lib/access/catalog";
import { levelFor } from "@/lib/access/policy";

describe("access catalog", () => {
  it("keys are unique and every parent exists", () => {
    const keys = CATALOG.map((a) => a.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const a of CATALOG) if (a.parent) expect(keys).toContain(a.parent);
  });

  it("starter roles only grant real areas at levels they support", () => {
    for (const r of STARTER_ROLES) {
      for (const [k, lvl] of Object.entries(r.grants)) {
        const area = CATALOG.find((a) => a.key === k);
        expect(area, `${r.id}: ${k}`).toBeDefined();
        expect(area!.levels, `${r.id}: ${k}`).toContain(lvl);
      }
    }
  });

  it("sensitive data and admin areas are default-deny", () => {
    for (const a of CATALOG.filter((x) => x.section === "Sensitive data" || x.section === "Admin")) expect(a.sensitive, a.key).toBe(true);
  });

  it("the work order calendar follows Maintenance unless a role sets it", () => {
    const area = CATALOG.find((a) => a.key === "maintenance.schedule");
    expect(area).toMatchObject({ parent: "maintenance", levels: ["view", "edit"] });
    expect(levelFor(CATALOG, { maintenance: "edit" }, "maintenance.schedule")).toBe("edit");
    expect(levelFor(CATALOG, { maintenance: "view" }, "maintenance.schedule")).toBe("view");
    expect(levelFor(CATALOG, { maintenance: "edit", "maintenance.schedule": "view" }, "maintenance.schedule")).toBe("view");
    expect(levelFor(CATALOG, {}, "maintenance.schedule")).toBe("none");
  });
});
