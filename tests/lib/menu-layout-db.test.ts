import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: { $queryRaw: vi.fn(), $executeRaw: vi.fn().mockResolvedValue(1), $executeRawUnsafe: vi.fn().mockResolvedValue(0) },
}));

import { prisma } from "@/lib/prisma";
import { getSavedMenu, saveMenu } from "@/lib/menu-layout-db";

afterEach(() => vi.clearAllMocks());

describe("menu layout storage", () => {
  it("reads the saved layout", async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValue([{ value: [{ item: "dashboard" }] }] as never);
    expect(await getSavedMenu()).toEqual([{ item: "dashboard" }]);
  });

  it("nothing saved → null (use the default)", async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValue([] as never);
    expect(await getSavedMenu()).toBeNull();
  });

  it("a DB error → null, so the sidebar still renders the default", async () => {
    vi.mocked(prisma.$queryRaw).mockRejectedValue(new Error("db down"));
    expect(await getSavedMenu()).toBeNull();
  });

  it("saves as JSON with who changed it; null resets to default", async () => {
    await saveMenu({ entries: [{ item: "dashboard" }], hidden: [] }, "paul@x.com");
    const vals = (vi.mocked(prisma.$executeRaw).mock.calls[0][0] as { values: unknown[] }).values;
    expect(vals).toContain(JSON.stringify({ entries: [{ item: "dashboard" }], hidden: [] }));
    expect(vals).toContain("paul@x.com");
    await saveMenu(null, "paul@x.com");
    expect(String((vi.mocked(prisma.$executeRaw).mock.calls[1][0] as { strings: string[] }).strings.join("?"))).toMatch(/DELETE/);
  });
});
