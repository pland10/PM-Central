import { NextResponse, type NextRequest } from "next/server";
import { PREVIEW_COOKIE, realAccess } from "@/lib/access/access";

// Admin → Access → People → "Preview": see the app exactly as one person's
// role allows. POST { email } starts it (people who can manage access only);
// DELETE ends it. The cookie is only honoured for access managers and can only
// narrow what they see (src/lib/access/access.ts → resolveAccess).
export const dynamic = "force-dynamic";

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

function crossSite(req: NextRequest): NextResponse | null {
  if (!(req.headers.get("content-type") || "").toLowerCase().startsWith("application/json")) return bad("Send JSON.", 415);
  const origin = req.headers.get("origin");
  if (origin && origin !== req.nextUrl.origin) return bad("Cross-site request refused.", 403);
  return null;
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const blocked = crossSite(req);
  if (blocked) return blocked;
  if (!(await realAccess()).can("admin.access", "edit")) return bad("Not found.", 404);
  const body = (await req.json().catch(() => ({}))) as { email?: unknown };
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!email.includes("@") || email.length > 200) return bad("Pick someone to preview.");
  const res = NextResponse.json({ ok: true });
  res.cookies.set(PREVIEW_COOKIE, email, { httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 60 * 60 });
  return res;
}

// Ending a preview only ever removes it, so anyone may (no gate needed).
export async function DELETE(): Promise<NextResponse> {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(PREVIEW_COOKIE, "", { httpOnly: true, sameSite: "lax", secure: true, path: "/", maxAge: 0 });
  return res;
}
