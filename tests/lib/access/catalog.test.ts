import { describe, expect, it } from "vitest";
import { CATALOG, STARTER_ROLES } from "@/lib/access/catalog";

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
});
