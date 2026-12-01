import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser } from "@/lib/auth/supabase-server";

const jar = vi.hoisted(() => ({ preview: undefined as string | undefined }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (n: string) => (n === "pmc_access_preview" && jar.preview ? { value: jar.preview } : undefined) }),
}));
vi.mock("@/lib/auth/supabase-server", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/lib/access/access-db", () => ({ getEnforcement: vi.fn(async () => false), getUserGrants: vi.fn() }));

import { getCurrentUser } from "@/lib/auth/supabase-server";
import { getUserGrants } from "@/lib/access/access-db";
import { resolveAccess, PREVIEW_COOKIE } from "@/lib/access/access";

const user = (over: Partial<AppUser> = {}): AppUser => ({
  id: "u1", email: "paul@pmi.com", name: "Paul", role: "admin", canDelete: false, canEditAll: false,
  dashboardOrder: null, dashboardHidden: null, ...over,
});

beforeEach(() => {
  vi.stubEnv("ACCESS_OWNER_EMAILS", "paul@pmi.com");
  jar.preview = undefined;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("Preview as (Admin → Access)", () => {
  it("uses the cookie name the API sets", () => {
    expect(PREVIEW_COOKIE).toBe("pmc_access_preview");
  });

  it("an owner previewing sees exactly the other person's role", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(user());
    vi.mocked(getUserGrants).mockResolvedValue({ roleId: "insp", roleName: "Inspector", grants: { properties: "view" } });
    jar.preview = "tech@pmi.com";
    const a = await resolveAccess();
    expect(a.preview).toEqual({ email: "tech@pmi.com", roleName: "Inspector" });
    expect(a.can("properties")).toBe(true);
    expect(a.can("accounting")).toBe(false);
    expect(a.can("admin.access", "edit")).toBe(false);
    expect(getUserGrants).toHaveBeenCalledWith("tech@pmi.com");
  });

  it("previewing someone with no role shows nothing", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(user());
    vi.mocked(getUserGrants).mockResolvedValue(null);
    jar.preview = "new@pmi.com";
    const a = await resolveAccess();
    expect(a.preview?.roleName).toBeNull();
    expect(a.can("dashboard")).toBe(false);
  });

  it("the cookie is ignored for people who can't manage access (it can never widen access)", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(user({ email: "pam@pmi.com", role: "user" }));
    vi.mocked(getUserGrants).mockResolvedValue({ roleId: "a", roleName: "Admin", grants: { accounting: "edit" } });
    jar.preview = "boss@pmi.com";
    const a = await resolveAccess();
    expect(a.preview).toBeUndefined();
    expect(a.can("accounting")).toBe(false); // legacy rules for a non-admin
  });

  it("without the cookie nothing changes", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(user());
    const a = await resolveAccess();
    expect(a.mode).toBe("full");
    expect(a.preview).toBeUndefined();
  });

  it("realAccess ignores the preview (so Exit always works)", async () => {
    const { realAccess } = await import("@/lib/access/access");
    vi.mocked(getCurrentUser).mockResolvedValue(user());
    jar.preview = "tech@pmi.com";
    vi.mocked(getUserGrants).mockResolvedValue(null);
    expect((await realAccess()).can("admin.access", "edit")).toBe(true);
  });
});
