import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: { property: { findMany: vi.fn() }, $queryRaw: vi.fn() } }));

import { prisma } from "@/lib/prisma";
import { loadDrawUnits } from "@/lib/owner-draw-units-db";

describe("loadDrawUnits", () => {
  it("groups active Rentvine properties by bare portfolio id", async () => {
    vi.mocked(prisma.property.findMany).mockResolvedValue([
      { externalId: "pmilighthouse:property:83", street1: "164 W 19th St", name: "164 W 19th St", portfolio: { externalId: "74" } },
      { externalId: "pmilighthouse:property:84", street1: "164 W 19th St", name: "164 W 19th St", portfolio: { externalId: "pmilighthouse:portfolio:74" } },
      { externalId: "pmilighthouse:property:12", street1: "1 Blue Sky Ct", name: "x", portfolio: { externalId: "9" } },
    ] as never);
    expect(await loadDrawUnits()).toEqual({
      "74": [
        { id: "83", street: "164 W 19th St" },
        { id: "84", street: "164 W 19th St" },
      ],
      "9": [{ id: "12", street: "1 Blue Sky Ct" }],
    });
  });

  it("a multi-unit building becomes one entry per active unit", async () => {
    vi.mocked(prisma.property.findMany).mockResolvedValue([
      { externalId: "pmilighthouse:property:48", street1: "9 Elm St", name: "9 Elm St", portfolio: { externalId: "45" } },
      { externalId: "pmilighthouse:property:50", street1: "1 Oak", name: "1 Oak", portfolio: { externalId: "46" } },
    ] as never);
    vi.mocked(prisma.$queryRaw).mockResolvedValue([
      { unit_id: "101", property_external_id: "48", name: "Unit 1" },
      { unit_id: "102", property_external_id: "48", name: "Unit 2" },
      { unit_id: "200", property_external_id: "50", name: "1 Oak" },
    ] as never);
    expect(await loadDrawUnits()).toEqual({
      "45": [
        { id: "48:101", street: "9 Elm St", name: "Unit 1", propertyId: "48" },
        { id: "48:102", street: "9 Elm St", name: "Unit 2", propertyId: "48" },
      ],
      "46": [{ id: "50", street: "1 Oak" }],
    });
  });

  it("still groups properties when the units table can't be read", async () => {
    vi.mocked(prisma.property.findMany).mockResolvedValue([
      { externalId: "pmilighthouse:property:48", street1: "9 Elm St", name: "9 Elm St", portfolio: { externalId: "45" } },
    ] as never);
    vi.mocked(prisma.$queryRaw).mockRejectedValue(new Error("no table"));
    expect(await loadDrawUnits()).toEqual({ "45": [{ id: "48", street: "9 Elm St" }] });
  });

  it("empty when the lookup fails", async () => {
    vi.mocked(prisma.property.findMany).mockRejectedValue(new Error("db down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await loadDrawUnits()).toEqual({});
  });
});
