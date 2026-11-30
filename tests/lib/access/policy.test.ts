import { describe, expect, it } from "vitest";
import { levelFor, type Area, type Grants } from "@/lib/access/policy";

const CATALOG: Area[] = [
  { key: "properties", section: "Properties", label: "Properties", levels: ["view", "edit"], legacy: "all" },
  { key: "properties.owners", section: "Properties", label: "Owner info", parent: "properties", levels: ["view"], sensitive: true, legacy: "all" },
  { key: "properties.notes", section: "Properties", label: "Notes", parent: "properties", levels: ["view", "edit"], legacy: "all" },
  { key: "accounting", section: "Accounting", label: "Accounting", levels: ["view", "edit"], sensitive: true, legacy: "accounting" },
];

describe("levelFor", () => {
  it("top-level areas: whatever the role grants, else none", () => {
    const g: Grants = { properties: "edit" };
    expect(levelFor(CATALOG, g, "properties")).toBe("edit");
    expect(levelFor(CATALOG, g, "accounting")).toBe("none");
  });

  it("a sensitive sub-area is hidden unless granted explicitly", () => {
    expect(levelFor(CATALOG, { properties: "edit" }, "properties.owners")).toBe("none");
    expect(levelFor(CATALOG, { properties: "edit", "properties.owners": "view" }, "properties.owners")).toBe("view");
  });

  it("a non-sensitive sub-area follows its parent when not set", () => {
    expect(levelFor(CATALOG, { properties: "view" }, "properties.notes")).toBe("view");
    expect(levelFor(CATALOG, { properties: "edit", "properties.notes": "none" }, "properties.notes")).toBe("none");
  });

  it("a sub-area never exceeds its parent (no tenant info without the property page)", () => {
    expect(levelFor(CATALOG, { "properties.owners": "view" }, "properties.owners")).toBe("none");
    expect(levelFor(CATALOG, { properties: "view", "properties.notes": "edit" }, "properties.notes")).toBe("view");
  });

  it("caps at the levels the area supports", () => {
    expect(levelFor(CATALOG, { properties: "edit", "properties.owners": "edit" }, "properties.owners")).toBe("view");
  });

  it("unknown keys are denied", () => {
    expect(levelFor(CATALOG, { nope: "edit" } as Grants, "nope")).toBe("none");
  });
});
