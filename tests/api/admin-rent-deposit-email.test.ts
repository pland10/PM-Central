import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/access/access", () => ({ apiGuard: vi.fn(async () => null) }));
vi.mock("@/lib/auth/supabase-server", () => ({ getCurrentUser: vi.fn(async () => ({ email: "paul@pmi.com" })) }));
vi.mock("@/lib/staff", () => ({
  listStaff: vi.fn(async () => [
    { name: "Pam", email: "pam@pmi.com" },
    { name: "John Ray", email: "jr@pmi.com" },
    { name: "Paul", email: "paul@pmi.com" },
  ]),
}));
vi.mock("@/lib/rent-deposit-db", () => ({
  getRentDepositRecipients: vi.fn(async () => ["jr@pmi.com"]),
  saveRentDepositRecipients: vi.fn(async (list: string[]) => list),
}));

import { apiGuard } from "@/lib/access/access";
import * as db from "@/lib/rent-deposit-db";
import { GET, PUT } from "@/app/api/admin/rent-deposit-email/route";

const put = (body: unknown) =>
  PUT(new NextRequest("https://pmilighthouse.app/api/admin/rent-deposit-email", { method: "PUT", body: JSON.stringify(body) }));

beforeEach(() => vi.mocked(apiGuard).mockResolvedValue(null));
afterEach(() => vi.clearAllMocks());

describe("Admin → Rent deposit email", () => {
  it("lists everyone who can be picked and who is picked", async () => {
    const d = await (await GET()).json();
    expect(d.staff).toHaveLength(3);
    expect(d.recipients).toEqual(["jr@pmi.com"]);
    expect(apiGuard).toHaveBeenCalledWith(["admin", "edit"]);
  });

  it("saves only real PM Central users", async () => {
    const res = await put({ recipients: ["pam@pmi.com", "JR@pmi.com", "paul@pmi.com", "outsider@x.com"] });
    expect(res.status).toBe(200);
    expect(db.saveRentDepositRecipients).toHaveBeenCalledWith(["pam@pmi.com", "jr@pmi.com", "paul@pmi.com"], "paul@pmi.com");
  });

  it("is admin only", async () => {
    const { NextResponse } = await import("next/server");
    vi.mocked(apiGuard).mockResolvedValue(NextResponse.json({ error: "no" }, { status: 403 }));
    expect((await GET()).status).toBe(403);
    expect((await put({ recipients: [] })).status).toBe(403);
    expect(db.saveRentDepositRecipients).not.toHaveBeenCalled();
  });
});
