import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/access/access", async (orig) => ({ ...(await orig<object>()), apiGuard: vi.fn(async () => null) }));
vi.mock("@/lib/auth/supabase-server", () => ({ getCurrentUser: vi.fn(async () => ({ email: "paul@pmi.com" })) }));
vi.mock("@/lib/menu-layout-db", () => ({ getSavedMenu: vi.fn(async () => null), saveMenu: vi.fn() }));

import { apiGuard } from "@/lib/access/access";
import { getSavedMenu, saveMenu } from "@/lib/menu-layout-db";
import { GET, PUT } from "@/app/api/admin/menu/route";
import { DEFAULT_HIDDEN, DEFAULT_MENU } from "@/lib/menu-layout";

const put = (body: unknown, headers: Record<string, string> = { "Content-Type": "application/json" }) =>
  PUT(new NextRequest("https://x/api/admin/menu", { method: "PUT", body: JSON.stringify(body), headers }));

beforeEach(() => vi.mocked(apiGuard).mockResolvedValue(null));
afterEach(() => vi.clearAllMocks());

describe("/api/admin/menu", () => {
  it("GET: the current layout (default when nothing saved) and every module's label", async () => {
    const body = await (await GET()).json();
    expect(body.layout).toEqual({ entries: DEFAULT_MENU, hidden: DEFAULT_HIDDEN });
    expect(body.items).toContainEqual(expect.objectContaining({ key: "dashboard", label: "Dashboard" }));
  });

  it("PUT saves a cleaned layout with who changed it", async () => {
    vi.mocked(getSavedMenu).mockResolvedValue(null);
    const res = await put({ layout: { entries: [{ heading: "Money", items: ["invoicing", "accounting", "bogus"] }], hidden: ["squatterWatch"] } });
    expect(res.status).toBe(200);
    const saved = vi.mocked(saveMenu).mock.calls[0][0]!;
    expect(saved.entries[0]).toEqual({ heading: "Money", items: ["invoicing", "accounting"] });
    expect(saved.entries.length).toBeGreaterThan(5); // the rest appended so nothing disappears
    expect(saved.hidden).toEqual(["squatterWatch"]);
    expect(vi.mocked(saveMenu).mock.calls[0][1]).toBe("paul@pmi.com");
  });

  it("PUT { reset: true } goes back to the default", async () => {
    await put({ reset: true });
    expect(saveMenu).toHaveBeenCalledWith(null, "paul@pmi.com");
  });

  it("needs Admin pages & settings (edit) to save, and same-site JSON", async () => {
    expect((await put({ layout: { entries: [] } }, { "Content-Type": "text/plain" })).status).toBe(415);
    vi.mocked(apiGuard).mockResolvedValue(new Response(null, { status: 403 }) as never);
    expect((await put({ layout: { entries: [] } })).status).toBe(403);
    expect(apiGuard).toHaveBeenCalledWith(["admin", "edit"]);
    expect(saveMenu).not.toHaveBeenCalled();
  });
});
