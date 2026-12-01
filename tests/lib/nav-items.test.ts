import { describe, expect, it } from "vitest";
import { NAV_ITEMS } from "@/components/nav-items";
import { FEATURE_AREA, featureVisible } from "@/lib/access/catalog";
import { reconcileMenu } from "@/lib/menu-layout";

describe("menu items", () => {
  it("include Notifications and Management, so Admin → Menu can place them", () => {
    const byKey = Object.fromEntries(NAV_ITEMS.map((n) => [n.feature, n]));
    expect(byKey.notifications).toMatchObject({ href: "/notifications", label: "Notifications" });
    expect(byKey.management).toMatchObject({ href: "/management", label: "Management" });
  });

  it("a saved menu from before them gets them added at the end, not lost", () => {
    const saved = { entries: [{ item: "dashboard" }, { heading: "Property Data", items: ["properties"] }], hidden: [] };
    const layout = reconcileMenu(saved, NAV_ITEMS.map((n) => n.feature));
    const tail = layout.entries.slice(-2);
    expect(tail).toEqual(expect.arrayContaining([{ item: "notifications" }, { item: "management" }]));
  });
});

describe("featureVisible", () => {
  const can = (allowed: string[]) => (key: string) => allowed.includes(key);

  it("shows Notifications to everyone (it's each person's own settings)", () => {
    expect(FEATURE_AREA.notifications).toBeNull();
    expect(featureVisible("notifications", can([]))).toBe(true);
  });

  it("shows Management only with Management access", () => {
    expect(featureVisible("management", can([]))).toBe(false);
    expect(featureVisible("management", can(["management"]))).toBe(true);
  });

  it("checks other items against their access area", () => {
    expect(featureVisible("workOrders", can(["maintenance"]))).toBe(true);
    expect(featureVisible("accounting", can(["dashboard"]))).toBe(false);
  });
});
