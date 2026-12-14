import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: { property: { findMany: vi.fn() } } }));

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

  it("empty when the lookup fails", async () => {
    vi.mocked(prisma.property.findMany).mockRejectedValue(new Error("db down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await loadDrawUnits()).toEqual({});
  });
});
