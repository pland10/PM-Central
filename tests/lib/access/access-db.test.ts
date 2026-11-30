import { afterEach, describe, expect, it, vi } from "vitest";

vi.unmock("@/lib/access/access-db"); // the real storage code (tests/setup.ts mocks it globally)

vi.mock("@/lib/prisma", () => ({
  prisma: { $queryRaw: vi.fn(), $executeRaw: vi.fn().mockResolvedValue(1), $executeRawUnsafe: vi.fn().mockResolvedValue(0) },
}));

import { prisma } from "@/lib/prisma";
import { routeQueries, sqlOf } from "../../helpers/sql";
import {
  deleteRole,
  getEnforcement,
  getUserGrants,
  listRoles,
  saveRole,
  setEnforcement,
  setUserRole,
} from "@/lib/access/access-db";

afterEach(() => vi.clearAllMocks());
const executed = () => vi.mocked(prisma.$executeRaw).mock.calls.map((c) => sqlOf(c[0]));
const params = (i: number) => (vi.mocked(prisma.$executeRaw).mock.calls[i][0] as { values: unknown[] }).values;

describe("access storage", () => {
  it("lists roles with their grants and how many people hold each", async () => {
    vi.mocked(prisma.$queryRaw).mockImplementation(
      routeQueries([
        [/FROM access_roles/, [{ id: "office", name: "Office staff", description: "", grants: { properties: "edit" }, users: 2 }]],
      ]) as never
    );
    expect(await listRoles()).toEqual([
      { id: "office", name: "Office staff", description: "", grants: { properties: "edit" }, users: 2 },
    ]);
  });

  it("drops grants for unknown areas or bad levels when saving", async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValue([] as never);
    await saveRole({ id: "office", name: "Office staff", description: "", grants: { properties: "edit", bogus: "edit", tenants: "admin" as never } }, "paul@x.com");
    const json = params(0).find((v) => typeof v === "string" && v.startsWith("{")) as string;
    expect(JSON.parse(json)).toEqual({ properties: "edit" });
    expect(executed().some((s) => /INSERT INTO access_audit/.test(s))).toBe(true);
  });

  it("won't delete a role people still hold", async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValue([{ n: 3 }] as never);
    await expect(deleteRole("office", "paul@x.com")).rejects.toThrow(/3 people/);
  });

  it("assigns a role by lower-cased email and logs it", async () => {
    await setUserRole("Pam@PMILighthouse.com", "office", "paul@x.com");
    expect(params(0)).toContain("pam@pmilighthouse.com");
    expect(executed().some((s) => /INSERT INTO access_audit/.test(s))).toBe(true);
  });

  it("removing someone's role deletes the row", async () => {
    await setUserRole("pam@x.com", null, "paul@x.com");
    expect(executed()[0]).toMatch(/DELETE FROM access_user_roles/);
  });

  it("a user's grants come from their role; no role → null", async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([{ role_id: "office", name: "Office staff", grants: { properties: "view" } }] as never);
    expect(await getUserGrants("pam@x.com")).toEqual({ roleId: "office", roleName: "Office staff", grants: { properties: "view" } });
    vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([] as never);
    expect(await getUserGrants("nobody@x.com")).toBeNull();
  });

  it("enforcement is off until switched on", async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([] as never);
    expect(await getEnforcement()).toBe(false);
    vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([{ value: "on" }] as never);
    expect(await getEnforcement()).toBe(true);
    await setEnforcement(true, "paul@x.com");
    expect(executed().some((s) => /access_settings/.test(s))).toBe(true);
  });
});
