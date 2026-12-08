import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/supabase-server", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/lib/photo-shrink", () => ({ shrinkPhoto: vi.fn() }));
const upload = vi.fn();
const getPublicUrl = vi.fn();
let configured = true;
vi.mock("@/lib/inspections/supabase", () => ({
  INSPECTION_PHOTOS_BUCKET: "inspection-photos",
  getInspectionsDb: () => (configured ? { storage: { from: () => ({ upload, getPublicUrl }) } } : null),
}));

import { getCurrentUser } from "@/lib/auth/supabase-server";
import { shrinkPhoto } from "@/lib/photo-shrink";
import { POST } from "@/app/api/work-orders/notes/images/route";

const URL = "https://pmilighthouse.app/api/work-orders/notes/images";
function send(file?: File) {
  const fd = new FormData();
  if (file) fd.append("image", file);
  return POST(new NextRequest(URL, { method: "POST", body: fd }));
}
const img = (name: string, type: string, bytes = 1000) => new File([new Uint8Array(bytes)], name, { type });

beforeEach(() => {
  configured = true;
  vi.mocked(getCurrentUser).mockResolvedValue({ id: "u1", email: "paul@pmi.com" } as never);
  vi.mocked(shrinkPhoto).mockImplementation(async (buffer, contentType) => ({ buffer, contentType, shrunk: false }));
  upload.mockResolvedValue({ error: null });
  getPublicUrl.mockImplementation((path: string) => ({ data: { publicUrl: `https://s.supabase.co/storage/v1/object/public/inspection-photos/${path}` } }));
});
afterEach(() => vi.clearAllMocks());

describe("POST /api/work-orders/notes/images", () => {
  it("needs a signed-in user", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(null);
    expect((await send(img("a.png", "image/png"))).status).toBe(401);
  });

  it("stores a picture under notes/ with an unguessable name and returns its link", async () => {
    const res = await send(img("leak.png", "image/png"));
    expect(res.status).toBe(201);
    const path = upload.mock.calls[0][0] as string;
    expect(path).toMatch(/^notes\/[0-9a-f-]{36}\.png$/);
    expect(upload.mock.calls[0][2]).toEqual({ contentType: "image/png" });
    expect((await res.json()).url).toBe(`https://s.supabase.co/storage/v1/object/public/inspection-photos/${path}`);
  });

  it("stores a shrunk photo as a jpg", async () => {
    vi.mocked(shrinkPhoto).mockResolvedValue({ buffer: Buffer.alloc(10), contentType: "image/jpeg", shrunk: true });
    await send(img("big.webp", "image/webp"));
    expect(upload.mock.calls[0][0]).toMatch(/\.jpg$/);
  });

  it("rejects files that aren't pictures, or are too big", async () => {
    expect((await send(img("x.svg", "image/svg+xml"))).status).toBe(400);
    expect((await send(img("x.html", "text/html"))).status).toBe(400);
    expect((await send()).status).toBe(400);
    expect((await send(img("huge.jpg", "image/jpeg", 16 * 1024 * 1024))).status).toBe(413);
    expect(upload).not.toHaveBeenCalled();
  });

  it("accepts an iPhone HEIC only if it converts to JPEG", async () => {
    expect((await send(img("p.heic", "image/heic"))).status).toBe(400);
    vi.mocked(shrinkPhoto).mockResolvedValue({ buffer: Buffer.alloc(10), contentType: "image/jpeg", shrunk: true });
    expect((await send(img("p.heic", "image/heic"))).status).toBe(201);
  });

  it("503s when storage isn't configured, 502s when the upload fails", async () => {
    configured = false;
    expect((await send(img("a.png", "image/png"))).status).toBe(503);
    configured = true;
    upload.mockResolvedValue({ error: { message: "boom" } });
    expect((await send(img("a.png", "image/png"))).status).toBe(502);
  });
});

describe("POST /api/work-orders/notes/images — PDFs", () => {
  const pdf = (name: string, body = "%PDF-1.7\n...") => new File([new TextEncoder().encode(body)], name, { type: "application/pdf" });

  it("stores a PDF with its name (under a random folder) and says it's a file", async () => {
    const res = await send(pdf("Roof quote (final).pdf"));
    expect(res.status).toBe(201);
    const path = upload.mock.calls[0][0] as string;
    expect(path).toMatch(/^notes\/[0-9a-f-]{36}\/Roof_quote_final\.pdf$/);
    expect(upload.mock.calls[0][2]).toEqual({ contentType: "application/pdf" });
    expect(await res.json()).toMatchObject({ kind: "file", name: "Roof quote (final).pdf" });
    expect(shrinkPhoto).not.toHaveBeenCalled();
  });

  it("refuses a file that's only named .pdf", async () => {
    const res = await send(pdf("evil.pdf", "<html><script>x</script>"));
    expect(res.status).toBe(400);
    expect(upload).not.toHaveBeenCalled();
  });

  it("pictures say they're pictures", async () => {
    expect(await (await send(img("leak.png", "image/png"))).json()).toMatchObject({ kind: "image" });
  });
});
