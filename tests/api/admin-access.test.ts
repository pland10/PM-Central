import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth/supabase-server", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/lib/access/access", () => ({ accessFor: vi.fn(), isAccessOwner: vi.fn(() => false), ENFORCEMENT_READY: true }));
vi.mock("@/lib/access/access-db", () => ({
  listRoles: vi.fn(async () => []),
  listUserRoles: vi.fn(async () => new Map([["pam@pmi.com", "office"]])),
  listAudit: vi.fn(async () => []),
  getEnforcement: vi.fn(async () => false),
  saveRole: vi.fn(),
  deleteRole: vi.fn(),
  setUserRole: vi.fn(),
  setEnforcement: vi.fn(),
}));
vi.mock("@/lib/inspections/supabase", () => ({
  getInspectionsDb: () => ({
    auth: {
      admin: {
        listUsers: async () => ({
          data: { users: [{ email: "pam@pmi.com", user_metadata: { full_name: "Pam" }, last_sign_in_at: "2026-11-29T10:00:00Z" }] },
        }),
      },
    },
  }),
}));

import { getCurrentUser } from "@/lib/auth/supabase-server";
import { accessFor } from "@/lib/access/access";
import * as db from "@/lib/access/access-db";
import { GET, POST } from "@/app/api/admin/access/route";

const post = (body: unknown) =>
  POST(new NextRequest("https://x/api/admin/access", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }));

const allow = (ok: boolean) =>
  vi.mocked(accessFor).mockResolvedValue({ mode: "legacy", roleName: null, level: () => (ok ? "edit" : "none"), can: () => ok });

beforeEach(() => {
  vi.mocked(getCurrentUser).mockResolvedValue({ id: "u1", email: "paul@pmi.com", name: "Paul", role: "admin" } as never);
  allow(true);
});
afterEach(() => vi.clearAllMocks());

describe("/api/admin/access", () => {
  it("is not found for people who can't manage access", async () => {
    allow(false);
    expect((await GET()).status).toBe(404);
    expect((await post({ action: "setUserRole", email: "a@b.com", roleId: "x" })).status).toBe(404);
    expect(db.setUserRole).not.toHaveBeenCalled();
  });

  it("lists every login with their role", async () => {
    const body = await (await GET()).json();
    expect(body.users).toEqual([
      expect.objectContaining({ email: "pam@pmi.com", name: "Pam", roleId: "office", lastSignIn: "2026-11-29T10:00:00Z" }),
    ]);
    expect(body.catalog.length).toBeGreaterThan(5);
  });

  it("assigns a role, recording who did it", async () => {
    const res = await post({ action: "setUserRole", email: "pam@pmi.com", roleId: "office" });
    expect(res.status).toBe(200);
    expect(db.setUserRole).toHaveBeenCalledWith("pam@pmi.com", "office", "paul@pmi.com");
  });

  it("saves a role with a generated id from its name", async () => {
    await post({ action: "saveRole", role: { name: "Field Team", description: "", grants: { properties: "view" } } });
    expect(db.saveRole).toHaveBeenCalledWith(
      expect.objectContaining({ id: "field-team", name: "Field Team", grants: { properties: "view" } }),
      "paul@pmi.com"
    );
  });

  it("rejects a role without a name", async () => {
    expect((await post({ action: "saveRole", role: { name: "  ", grants: {} } })).status).toBe(400);
  });

  it("explains why a role can't be deleted", async () => {
    vi.mocked(db.deleteRole).mockRejectedValue(new Error("2 people still have this role — move them to another role first."));
    const res = await post({ action: "deleteRole", id: "office" });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/2 people/);
  });

  it("adds the starter roles", async () => {
    await post({ action: "seed" });
    expect(vi.mocked(db.saveRole).mock.calls.map((c) => c[0].id)).toEqual(["admin", "office", "accounting", "inspector", "external"]);
  });

  it("switches enforcement", async () => {
    await post({ action: "enforce", on: true });
    expect(db.setEnforcement).toHaveBeenCalledWith(true, "paul@pmi.com");
  });
});
