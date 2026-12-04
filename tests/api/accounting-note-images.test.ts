import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let canAccounting = true;
vi.mock("@/lib/access/access", async (orig) => ({
  ...(await orig<object>()),
  apiGuard: async () => null,
  getAccess: async () => ({ can: (area: string) => area === "accounting" && canAccounting }),
}));
vi.mock("@/config/features", () => ({ isFeatureEnabled: vi.fn(() => true) }));
vi.mock("@/lib/auth/supabase-server", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/lib/photo-shrink", () => ({ shrinkPhoto: vi.fn() }));
const upload = vi.fn();
vi.mock("@/lib/inspections/supabase", () => ({
  INSPECTION_PHOTOS_BUCKET: "inspection-photos",
  getInspectionsDb: () => ({
    storage: { from: () => ({ upload, getPublicUrl: (p: string) => ({ data: { publicUrl: `https://s.co/${p}` } }) }) },
  }),
}));

import { getCurrentUser } from "@/lib/auth/supabase-server";
import { isFeatureEnabled } from "@/config/features";
import { shrinkPhoto } from "@/lib/photo-shrink";
import { POST } from "@/app/api/accounting/note-images/route";

const send = (file: File) => {
  const fd = new FormData();
  fd.append("image", file);
  return POST(new NextRequest("https://pmilighthouse.app/api/accounting/note-images", { method: "POST", body: fd }));
};
const png = () => new File([new Uint8Array(100)], "receipt.png", { type: "image/png" });

beforeEach(() => {
  canAccounting = true;
  vi.mocked(isFeatureEnabled).mockReturnValue(true);
  vi.mocked(getCurrentUser).mockResolvedValue({ id: "u1", email: "pam@pmi.com" } as never);
  vi.mocked(shrinkPhoto).mockImplementation(async (buffer, contentType) => ({ buffer, contentType, shrunk: false }));
  upload.mockResolvedValue({ error: null });
});
afterEach(() => vi.clearAllMocks());

describe("POST /api/accounting/note-images", () => {
  it("stores the picture in its own accounting folder and returns the link", async () => {
    const res = await send(png());
    expect(res.status).toBe(201);
    const path = upload.mock.calls[0][0] as string;
    expect(path).toMatch(/^accounting-notes\/[0-9a-f-]{36}\.png$/);
    expect((await res.json()).url).toBe(`https://s.co/${path}`);
  });

  it("is hidden from people without Accounting access", async () => {
    canAccounting = false;
    expect((await send(png())).status).toBe(404);
    expect(upload).not.toHaveBeenCalled();
  });

  it("is hidden when Accounting is turned off", async () => {
    vi.mocked(isFeatureEnabled).mockReturnValue(false);
    expect((await send(png())).status).toBe(404);
  });

  it("rejects things that aren't pictures", async () => {
    expect((await send(new File(["<svg/>"], "x.svg", { type: "image/svg+xml" }))).status).toBe(400);
  });
});
