import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/access/access", async (orig) => ({ ...(await orig<object>()), apiGuard: vi.fn(async () => null) }));
vi.mock("@/lib/auth/supabase-server", () => ({ getCurrentUser: vi.fn(async () => ({ email: "paul@pmi.com" })) }));
vi.mock("@/lib/qb-exempt-db", () => ({ saveQbExemptAccounts: vi.fn(async (l: string[]) => l) }));

import { apiGuard } from "@/lib/access/access";
import { saveQbExemptAccounts } from "@/lib/qb-exempt-db";
import { PUT } from "@/app/api/admin/qb-exempt/route";

const put = (body: unknown, headers: Record<string, string> = { "Content-Type": "application/json" }) =>
  PUT(new NextRequest("https://x/api/admin/qb-exempt", { method: "PUT", body: JSON.stringify(body), headers }));

beforeEach(() => vi.mocked(apiGuard).mockResolvedValue(null));
afterEach(() => vi.clearAllMocks());

describe("/api/admin/qb-exempt", () => {
  it("saves the account list with who changed it", async () => {
    const res = await put({ accounts: ["Trust", "Escrow - Standard"] });
    expect(res.status).toBe(200);
    expect(saveQbExemptAccounts).toHaveBeenCalledWith(["Trust", "Escrow - Standard"], "paul@pmi.com");
  });

  it("needs Admin pages & settings (edit), same-site JSON and a list", async () => {
    expect((await put({ accounts: "Trust" })).status).toBe(400);
    expect((await put({ accounts: [] }, { "Content-Type": "text/plain" })).status).toBe(415);
    vi.mocked(apiGuard).mockResolvedValue(new Response(null, { status: 403 }) as never);
    expect((await put({ accounts: [] })).status).toBe(403);
    expect(apiGuard).toHaveBeenCalledWith(["admin", "edit"]);
  });
});
