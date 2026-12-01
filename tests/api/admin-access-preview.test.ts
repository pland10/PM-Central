import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/access/access", () => ({ realAccess: vi.fn(), PREVIEW_COOKIE: "pmc_access_preview" }));

import { realAccess } from "@/lib/access/access";
import { POST, DELETE } from "@/app/api/admin/access/preview/route";

const allow = (ok: boolean) =>
  vi.mocked(realAccess).mockResolvedValue({ mode: "full", roleName: null, level: () => (ok ? "edit" : "none"), can: () => ok });
const req = (method: string, body?: unknown, headers: Record<string, string> = { "Content-Type": "application/json" }) =>
  new NextRequest("https://x/api/admin/access/preview", { method, body: body ? JSON.stringify(body) : undefined, headers });

afterEach(() => vi.clearAllMocks());

describe("/api/admin/access/preview", () => {
  it("starts a preview: sets an http-only cookie with the email", async () => {
    allow(true);
    const res = await POST(req("POST", { email: "Tech@PMI.com" }));
    expect(res.status).toBe(200);
    const c = res.cookies.get("pmc_access_preview");
    expect(c?.value).toBe("tech@pmi.com");
    expect(c?.httpOnly).toBe(true);
  });

  it("is not found for people who can't manage access", async () => {
    allow(false);
    expect((await POST(req("POST", { email: "a@b.com" }))).status).toBe(404);
  });

  it("rejects a missing email and cross-site posts", async () => {
    allow(true);
    expect((await POST(req("POST", { email: "nope" }))).status).toBe(400);
    expect((await POST(req("POST", { email: "a@b.com" }, { "Content-Type": "text/plain" }))).status).toBe(415);
    expect((await POST(req("POST", { email: "a@b.com" }, { "Content-Type": "application/json", Origin: "https://evil.example" }))).status).toBe(403);
  });

  it("exit clears the cookie (always allowed — it only removes the preview)", async () => {
    allow(false);
    const res = await DELETE();
    expect(res.status).toBe(200);
    expect(res.cookies.get("pmc_access_preview")?.value).toBe("");
  });
});
