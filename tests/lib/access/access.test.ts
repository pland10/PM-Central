import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser } from "@/lib/auth/supabase-server";

vi.mock("@/lib/access/access-db", () => ({ getEnforcement: vi.fn(), getUserGrants: vi.fn() }));
const flags = vi.hoisted(() => ({ ready: true }));
vi.mock("@/lib/access/catalog", () => ({
  get ENFORCEMENT_READY() {
    return flags.ready;
  },
  CATALOG: [
    { key: "properties", section: "P", label: "Properties", levels: ["view", "edit"], legacy: "all" },
    { key: "properties.owners", section: "P", label: "Owners", parent: "properties", levels: ["view"], sensitive: true, legacy: "all" },
    { key: "admin.data", section: "Admin", label: "Data", levels: ["view", "edit"], legacy: "admin" },
    { key: "accounting", section: "A", label: "Accounting", levels: ["view", "edit"], sensitive: true, legacy: "accounting" },
    { key: "accounting.approve", section: "A", label: "Approve", parent: "accounting", levels: ["edit"], sensitive: true, legacy: "approver" },
  ],
}));

import { getEnforcement, getUserGrants } from "@/lib/access/access-db";
import { accessFor, isAccessOwner } from "@/lib/access/access";

const user = (over: Partial<AppUser> = {}): AppUser => ({
  id: "u1", email: "pam@pmi.com", name: "Pam", role: "user", canDelete: false, canEditAll: false,
  dashboardOrder: null, dashboardHidden: null, ...over,
});

beforeEach(() => {
  vi.mocked(getEnforcement).mockResolvedValue(false);
  vi.mocked(getUserGrants).mockResolvedValue(null);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("owners", () => {
  it("are ACCESS_OWNER_EMAILS when set, else admins", () => {
    expect(isAccessOwner(user({ role: "admin" }))).toBe(true);
    vi.stubEnv("ACCESS_OWNER_EMAILS", "Paul@PMI.com");
    expect(isAccessOwner(user({ role: "admin" }))).toBe(false);
    expect(isAccessOwner(user({ email: "paul@pmi.com" }))).toBe(true);
  });

  it("always get everything, even with enforcement on and no role", async () => {
    vi.stubEnv("ACCESS_OWNER_EMAILS", "paul@pmi.com");
    vi.mocked(getEnforcement).mockResolvedValue(true);
    const a = await accessFor(user({ email: "paul@pmi.com" }));
    expect(a.mode).toBe("full");
    expect(a.can("accounting.approve", "edit")).toBe(true);
  });

  it("the Basic-Auth operator (no Supabase user) gets everything", async () => {
    expect((await accessFor(null)).can("admin.data", "edit")).toBe(true);
  });

  it("in Supabase mode, no user (e.g. a failed lookup) gets nothing — never full access", async () => {
    vi.stubEnv("AUTH_MODE", "supabase");
    const a = await accessFor(null);
    expect(a.can("properties")).toBe(false);
    expect(isAccessOwner(null)).toBe(false);
  });
});

describe("enforcement off — the app's old rules", () => {
  it("non-admins: everyday areas yes, admin pages no, Accounting only if on its list", async () => {
    const a = await accessFor(user());
    expect(a.mode).toBe("legacy");
    expect(a.can("properties", "edit")).toBe(true);
    expect(a.can("properties.owners")).toBe(true);
    expect(a.can("admin.data")).toBe(false);
    expect(a.can("accounting")).toBe(false);
    vi.stubEnv("ACCOUNTING_ALLOWED_EMAILS", "pam@pmi.com");
    expect((await accessFor(user())).can("accounting", "edit")).toBe(true);
  });

  it("approving draws follows the approver list", async () => {
    vi.stubEnv("ACCESS_OWNER_EMAILS", "paul@pmi.com");
    vi.stubEnv("ACCOUNTING_ALLOWED_EMAILS", "pam@pmi.com");
    vi.stubEnv("OWNER_DRAW_APPROVER_EMAILS", "boss@pmi.com");
    expect((await accessFor(user())).can("accounting.approve", "edit")).toBe(false);
    vi.stubEnv("OWNER_DRAW_APPROVER_EMAILS", "pam@pmi.com");
    expect((await accessFor(user())).can("accounting.approve", "edit")).toBe(true);
  });
});

describe("enforcement on — the person's role", () => {
  beforeEach(() => {
    vi.stubEnv("ACCESS_OWNER_EMAILS", "paul@pmi.com");
    vi.mocked(getEnforcement).mockResolvedValue(true);
  });

  it("grants exactly what the role allows", async () => {
    vi.mocked(getUserGrants).mockResolvedValue({ roleId: "office", roleName: "Office", grants: { properties: "view" } });
    const a = await accessFor(user({ role: "admin" })); // admin flag doesn't matter any more
    expect(a.mode).toBe("enforced");
    expect(a.roleName).toBe("Office");
    expect(a.can("properties")).toBe(true);
    expect(a.can("properties", "edit")).toBe(false);
    expect(a.can("properties.owners")).toBe(false);
    expect(a.can("admin.data")).toBe(false);
  });

  it("ignores an 'on' switch while the code says enforcement isn't ready", async () => {
    flags.ready = false;
    try {
      expect((await accessFor(user())).mode).toBe("legacy");
    } finally {
      flags.ready = true;
    }
  });

  it("no role → nothing", async () => {
    const a = await accessFor(user());
    expect(a.can("properties")).toBe(false);
  });

  it("if access can't be read, it fails closed", async () => {
    vi.mocked(getEnforcement).mockRejectedValue(new Error("db down"));
    const a = await accessFor(user());
    expect(a.can("properties")).toBe(false);
  });
});

describe("apiGuard", () => {
  it("403s unless every listed area is allowed", async () => {
    vi.resetModules();
    vi.doMock("@/lib/auth/supabase-server", () => ({ getCurrentUser: async () => user() }));
    const { apiGuard } = await import("@/lib/access/access");
    expect(await apiGuard(["properties"])).toBeNull();
    const res = await apiGuard(["properties"], ["admin.data"]);
    expect(res?.status).toBe(403);
    vi.doUnmock("@/lib/auth/supabase-server");
  });
});
