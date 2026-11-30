import { NextRequest, NextResponse } from "next/server";
import { getDataSource } from "@/config/data-sources";
import { activeRun, latestRunState } from "@/lib/dispatch";
import { apiGuard, getAccess } from "@/lib/access/access";

// Admin-only, polled by the Refresh button on the admin Data page:
//   ?source=<id>&since=<ISO time> — how is the run started at `since` doing?
//   ?source=<id>&active=1         — is a run already queued/running? (on page load)
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const noAccess = await apiGuard(["admin", "view"]);
  if (noAccess) return noAccess;
  if (!(await getAccess()).can("admin", "edit")) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }
  const source = getDataSource(req.nextUrl.searchParams.get("source") ?? "");
  if (!source) return NextResponse.json({ error: "Unknown data source." }, { status: 400 });
  if (req.nextUrl.searchParams.get("active") === "1") return NextResponse.json(await activeRun(source));
  const since = new Date(req.nextUrl.searchParams.get("since") ?? "");
  if (Number.isNaN(since.getTime())) return NextResponse.json({ error: "Bad since time." }, { status: 400 });

  return NextResponse.json(await latestRunState(source, since));
}
