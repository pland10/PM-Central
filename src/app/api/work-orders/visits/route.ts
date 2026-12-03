import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { apiGuard } from "@/lib/access/access";
import { getCurrentUser } from "@/lib/auth/supabase-server";
import { resolveWorkOrderId } from "@/lib/created-work-orders";
import { etToUtcIso, nextVisitByWo, parseVisitInput } from "@/lib/wo-visits";
import { assignableStaff, createVisit, deleteVisit, getVisit, listUpcomingVisits, listVisits, updateVisit } from "@/lib/wo-visits-db";
import { notifyVisitPeople } from "@/lib/notify-wo-visit";

// Work order calendar (Maintenance → Calendar). GET ?from&to (New York dates,
// `to` exclusive), or GET ?upcoming=1 (each work order's next visit) needs view on "maintenance.schedule"; scheduling (POST),
// changing (PATCH { id, ... }) and removing (DELETE ?id=) need edit. People put
// on a visit get a push (./notify-wo-visit.ts) if they opted in.
export const dynamic = "force-dynamic";

const isDate = (v: string | null): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const MAX_DAYS = 62;

export async function GET(req: NextRequest) {
  const noAccess = await apiGuard(["maintenance.schedule", "view"]);
  if (noAccess) return noAccess;
  if (req.nextUrl.searchParams.get("upcoming")) {
    try {
      return NextResponse.json({ next: nextVisitByWo(await listUpcomingVisits(), Date.now()) });
    } catch (e) {
      console.error("[wo-visits] upcoming failed:", e);
      return NextResponse.json({ error: "Could not load the schedule." }, { status: 500 });
    }
  }
  const from = req.nextUrl.searchParams.get("from");
  const to = req.nextUrl.searchParams.get("to");
  if (!isDate(from) || !isDate(to) || to <= from || Date.parse(to) - Date.parse(from) > MAX_DAYS * 86_400_000) {
    return NextResponse.json({ error: "Pick a date range." }, { status: 400 });
  }
  try {
    const visits = await listVisits(etToUtcIso(from, "00:00"), etToUtcIso(to, "00:00"));
    return NextResponse.json({ visits });
  } catch (e) {
    console.error("[wo-visits] list failed:", e);
    return NextResponse.json({ error: "Could not load the calendar." }, { status: 500 });
  }
}

// Body → the visit to save (with the work order resolved), or an error response.
async function readVisit(b: Record<string, unknown>) {
  const staff = await assignableStaff();
  const parsed = parseVisitInput(b, staff.map((s) => s.email));
  if ("error" in parsed) return { res: NextResponse.json({ error: parsed.error }, { status: 400 }) };
  const woId = await resolveWorkOrderId(prisma, parsed.woId);
  if (!woId) return { res: NextResponse.json({ error: "Work order not found." }, { status: 404 }) };
  const woNumber = typeof b.woNumber === "string" ? b.woNumber.trim().slice(0, 20) : "";
  return { visit: { ...parsed, woId, woNumber } };
}

export async function POST(req: NextRequest) {
  const noAccess = await apiGuard(["maintenance.schedule", "edit"]);
  if (noAccess) return noAccess;
  const user = await getCurrentUser();
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== "object") return NextResponse.json({ error: "Bad request." }, { status: 400 });
  try {
    const r = await readVisit(b);
    if (r.res) return r.res;
    const visit = await createVisit(r.visit, user?.email ?? "operator");
    await notifyVisitPeople({ visit, before: null, byEmail: user?.email ?? null });
    return NextResponse.json({ visit });
  } catch (e) {
    console.error("[wo-visits] create failed:", e);
    return NextResponse.json({ error: "Could not save." }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const noAccess = await apiGuard(["maintenance.schedule", "edit"]);
  if (noAccess) return noAccess;
  const user = await getCurrentUser();
  const b = await req.json().catch(() => null);
  const id = Number(b?.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  try {
    const r = await readVisit(b);
    if (r.res) return r.res;
    const before = await getVisit(id);
    const visit = await updateVisit(id, r.visit);
    if (!visit) return NextResponse.json({ error: "That visit is gone." }, { status: 404 });
    await notifyVisitPeople({ visit, before, byEmail: user?.email ?? null });
    return NextResponse.json({ visit });
  } catch (e) {
    console.error("[wo-visits] update failed:", e);
    return NextResponse.json({ error: "Could not save." }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const noAccess = await apiGuard(["maintenance.schedule", "edit"]);
  if (noAccess) return noAccess;
  const id = Number(req.nextUrl.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  try {
    await deleteVisit(id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[wo-visits] delete failed:", e);
    return NextResponse.json({ error: "Could not remove." }, { status: 500 });
  }
}
