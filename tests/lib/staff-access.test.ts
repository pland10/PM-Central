import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const users = [
  { email: "paul@pmi.com", user_metadata: { full_name: "Paul" }, app_metadata: { role: "admin" } },
  { email: "pam@pmi.com", user_metadata: { full_name: "Pam" }, app_metadata: {} },
  { email: "tech@pmi.com", user_metadata: { full_name: "Tech" }, app_metadata: {} },
];
vi.mock("@/lib/inspections/supabase", () => ({
  getInspectionsDb: () => ({ auth: { admin: { listUsers: async () => ({ data: { users } }) } } }),
}));
vi.mock("@/lib/access/access-db", () => ({
  getEnforcement: vi.fn(),
  listRoles: vi.fn(async () => [
    { id: "acct", name: "Accounting", description: "", grants: { accounting: "view" }, users: 1 },
    { id: "field", name: "Field", description: "", grants: { properties: "view" }, users: 1 },
  ]),
  listUserRoles: vi.fn(async () => new Map([["pam@pmi.com", "acct"], ["tech@pmi.com", "field"]])),
}));
vi.mock("@/lib/access/catalog", async (orig) => ({ ...(await orig<object>()), ENFORCEMENT_READY: true }));

import { getEnforcement } from "@/lib/access/access-db";
import { listAccountingStaff } from "@/lib/staff";

beforeEach(() => vi.stubEnv("ACCESS_OWNER_EMAILS", "paul@pmi.com"));
afterEach(() => vi.unstubAllEnvs());

describe("listAccountingStaff (who a transaction note can be emailed to)", () => {
  it("enforcement off: the old Accounting rule", async () => {
    vi.mocked(getEnforcement).mockResolvedValue(false);
    vi.stubEnv("ACCOUNTING_ALLOWED_EMAILS", "tech@pmi.com");
    expect((await listAccountingStaff()).map((s) => s.email)).toEqual(["tech@pmi.com"]);
  });

  it("enforcement on: owners plus people whose role grants Accounting", async () => {
    vi.mocked(getEnforcement).mockResolvedValue(true);
    vi.stubEnv("ACCOUNTING_ALLOWED_EMAILS", "tech@pmi.com");
    expect((await listAccountingStaff()).map((s) => s.email).sort()).toEqual(["pam@pmi.com", "paul@pmi.com"]);
  });
});

describe("listAccountingStaff with no owner list", () => {
  it("counts admins as owners", async () => {
    vi.stubEnv("ACCESS_OWNER_EMAILS", "");
    vi.mocked(getEnforcement).mockResolvedValue(true);
    expect((await listAccountingStaff()).map((s) => s.email).sort()).toEqual(["pam@pmi.com", "paul@pmi.com"]);
  });
});
