import { NextResponse, type NextRequest } from "next/server";
import { apiGuard } from "@/lib/access/access";
import { getCurrentUser } from "@/lib/auth/supabase-server";
import { isFeatureEnabled } from "@/config/features";
import { NAV_ITEMS } from "@/components/nav-items";
import { reconcileMenu } from "@/lib/menu-layout";
import { getSavedMenu, saveMenu } from "@/lib/menu-layout-db";

// Admin → Menu: the sidebar's order and groups. GET for the editor; PUT saves
// { layout: { entries, hidden } } (cleaned: known modules only, nothing lost)
// or { reset: true }.
export const dynamic = "force-dynamic";

const keys = () => NAV_ITEMS.map((n) => n.feature);

export async function GET(): Promise<NextResponse> {
  const noAccess = await apiGuard(["admin", "view"]);
  if (noAccess) return noAccess;
  return NextResponse.json({
    layout: reconcileMenu(await getSavedMenu(), keys()),
    items: NAV_ITEMS.map((n) => ({ key: n.feature, label: n.label, enabled: isFeatureEnabled(n.feature) })),
  });
}

export async function PUT(req: NextRequest): Promise<NextResponse> {
  if (!(req.headers.get("content-type") || "").toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ error: "Send JSON." }, { status: 415 });
  }
  const origin = req.headers.get("origin");
  if (origin && origin !== req.nextUrl.origin) return NextResponse.json({ error: "Cross-site request refused." }, { status: 403 });
  const noAccess = await apiGuard(["admin", "edit"]);
  if (noAccess) return noAccess;
  const actor = (await getCurrentUser())?.email || "basic-auth";
  const body = (await req.json().catch(() => ({}))) as { layout?: unknown; reset?: unknown };
  if (body.reset === true) {
    await saveMenu(null, actor);
    return NextResponse.json({ ok: true });
  }
  const l = body.layout as { entries?: unknown } | undefined;
  if (!l || typeof l !== "object" || !Array.isArray(l.entries)) return NextResponse.json({ error: "Missing layout." }, { status: 400 });
  const layout = reconcileMenu(body.layout, keys());
  await saveMenu(layout, actor);
  return NextResponse.json({ ok: true, layout });
}
