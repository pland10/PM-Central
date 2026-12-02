import { NextResponse, type NextRequest } from "next/server";
import { apiGuard } from "@/lib/access/access";
import { getCurrentUser } from "@/lib/auth/supabase-server";
import { saveQbExemptAccounts } from "@/lib/qb-exempt-db";

// Admin → Transaction filters → "Accounts that don't go into QuickBooks":
// PUT { accounts: string[] } saves the trust-account list (src/lib/qb-exempt.ts).
export const dynamic = "force-dynamic";

export async function PUT(req: NextRequest): Promise<NextResponse> {
  if (!(req.headers.get("content-type") || "").toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ error: "Send JSON." }, { status: 415 });
  }
  const origin = req.headers.get("origin");
  if (origin && origin !== req.nextUrl.origin) return NextResponse.json({ error: "Cross-site request refused." }, { status: 403 });
  const noAccess = await apiGuard(["admin", "edit"]);
  if (noAccess) return noAccess;
  const body = (await req.json().catch(() => ({}))) as { accounts?: unknown };
  if (!Array.isArray(body.accounts)) return NextResponse.json({ error: "Missing accounts." }, { status: 400 });
  const actor = (await getCurrentUser())?.email || "basic-auth";
  const accounts = await saveQbExemptAccounts(body.accounts, actor);
  return NextResponse.json({ ok: true, accounts });
}
