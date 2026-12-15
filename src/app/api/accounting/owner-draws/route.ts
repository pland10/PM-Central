import { NextRequest, NextResponse } from "next/server";
import { isFeatureEnabled } from "@/config/features";
import { getCurrentUser } from "@/lib/auth/supabase-server";
import { drawFigures, isMonthKey, monthKeyET, type DrawSnapshot } from "@/lib/owner-draws";
import {
  getDrawRecord,
  listDrawRecords,
  listDrawUnitRecords,
  setDrawLock,
  setDrawOverride,
  setDrawStatus,
  setDrawUnitValue,
  type DrawField,
} from "@/lib/owner-draws-db";
import { loadOwnerDrawData } from "@/lib/owner-draws-rentvine";
import { apiGuard, getAccess } from "@/lib/access/access";

// Accounting → Owner Draws: save one change to one owner's row for a month.
//   { month, portfolioId, action, field?, value?, expectDue? }
//   set        field balance|reserve|unpaid, value number (or null = back to Rentvine)
//   approve    approvers only; freezes today's Rentvine figures. expectDue is the
//              amount on the approver's screen — refused if Rentvine has moved.
//   unapprove  approvers only
//   paid / unpaid
//   unitSet    owners with 2+ units: propertyId, field balance|reserve|unpaid,
//              value number (or null = not entered / default). Returns unitRecords too.
//   lock       freezes today's figures deliberately (no approve/pay needed), same
//              expectDue guard. unlock drops the freeze (back to live).
// Returns the saved record.
// GET ?month= returns the month's saved records — the page polls this so one
// person's lock/approve/paid shows on another's screen without a hard refresh.
// It reads only app records (never the rate-limited Rentvine report).
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const FIELDS: DrawField[] = ["balance", "reserve", "unpaid"];
const MAX_AMOUNT = 10_000_000;

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function POST(req: NextRequest) {
  const noAccess = await apiGuard(["accounting", "edit"]);
  if (noAccess) return noAccess;
  if (!isFeatureEnabled("accounting")) return bad("Not found.", 404);
  const user = await getCurrentUser();
  if (!(await getAccess()).can("accounting")) return bad("Not found.", 404);
  const by = user ? user.name || user.email || "user" : "admin";

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const { month, action } = body;
  const portfolioId = typeof body.portfolioId === "string" ? body.portfolioId.trim() : "";
  if (!isMonthKey(month)) return bad("Pick a month.");
  if (!portfolioId || portfolioId.length > 40) return bad("Missing portfolio.");

  const current = await getDrawRecord(month, portfolioId);

  // Rentvine's figures for this portfolio right now, to freeze on approve/paid.
  async function liveSnapshot(): Promise<DrawSnapshot | NextResponse> {
    if (month !== monthKeyET()) return bad("Rentvine only has today's numbers — open the current month.", 409);
    // Prefer today's live figures. If Rentvine is briefly rate-limiting (429),
    // loadOwnerDrawData falls back to the last good (cached) figures — the same
    // ones already on the approver's screen — flagged stale. We freeze those
    // rather than fail: the expectDue guard below refuses the approval unless
    // they still match what the approver saw, so we never freeze numbers that
    // weren't reviewed. Only a hard failure with nothing cached is refused.
    const data = await loadOwnerDrawData(portfolioId, { fresh: true });
    if (!data.ok) return bad(data.error, data.busy ? 503 : 502);
    const p = data.portfolios.find((x) => x.portfolioId === portfolioId);
    if (!p) return bad("That portfolio isn't in Rentvine.", 404);
    const { portfolioId: _id, ...rest } = p;
    void _id;
    return { ...rest, bills: data.bills.get(portfolioId) ?? [] };
  }

  switch (action) {
    case "unitSet": {
      const propertyId = typeof body.propertyId === "string" ? body.propertyId.trim() : "";
      if (!propertyId || propertyId.length > 40) return bad("Missing unit.");
      const field = body.field as DrawField;
      if (!FIELDS.includes(field)) return bad("Unknown field.");
      const value = body.value;
      if (value !== null && (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > MAX_AMOUNT)) {
        return bad("Enter an amount.");
      }
      if (current?.paidAt) return bad("This draw is marked paid — untick Paid before changing the numbers.", 409);
      if (current?.lockedAt) return bad("This draw is locked — unlock it before changing the numbers.", 409);
      await setDrawUnitValue(month, portfolioId, propertyId, field, value === null ? null : Math.round(value * 100) / 100, by);
      return NextResponse.json({ record: current ?? null, unitRecords: await listDrawUnitRecords(month) });
    }
    case "set": {
      const field = body.field as DrawField;
      if (!FIELDS.includes(field)) return bad("Unknown field.");
      const value = body.value;
      if (value !== null && (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > MAX_AMOUNT)) {
        return bad("Enter an amount.");
      }
      if (current?.paidAt) return bad("This draw is marked paid — untick Paid before changing the numbers.", 409);
      if (current?.lockedAt) return bad("This draw is locked — unlock it before changing the numbers.", 409);
      await setDrawOverride(month, portfolioId, field, value === null ? null : Math.round(value * 100) / 100, by);
      break;
    }
    case "approve":
    case "paid":
    case "lock": {
      if (action === "approve" && !(await getAccess()).can("accounting.approve", "edit")) return bad("Only the approver can approve draws.", 403);
      let snapshot: DrawSnapshot | null = null;
      if (!current?.snapshot) {
        const snap = await liveSnapshot();
        if (snap instanceof NextResponse) return snap;
        snapshot = snap;
      }
      if ((action === "approve" || action === "lock") && typeof body.expectDue === "number") {
        const base = snapshot ?? current!.snapshot!;
        const due = drawFigures(base, {
          balance: current?.balanceOverride,
          reserve: current?.reserveOverride,
          unpaid: current?.unpaidOverride,
        }).due;
        if (Math.abs(due - body.expectDue) >= 0.005) {
          return bad("Rentvine's numbers changed since you opened the page — refresh and check before locking.", 409);
        }
      }
      if (action === "lock") await setDrawLock(month, portfolioId, true, by, snapshot);
      else await setDrawStatus(month, portfolioId, action === "approve" ? "approved" : "paid", true, by, snapshot);
      break;
    }
    case "unapprove":
    case "unpaid":
    case "unlock": {
      if (action === "unapprove" && !(await getAccess()).can("accounting.approve", "edit")) return bad("Only the approver can undo an approval.", 403);
      if (action === "unlock") await setDrawLock(month, portfolioId, false, by, null);
      else await setDrawStatus(month, portfolioId, action === "unapprove" ? "approved" : "paid", false, by, null);
      break;
    }
    default:
      return bad("Unknown action.");
  }

  return NextResponse.json({ record: await getDrawRecord(month, portfolioId) });
}

// Poll: the month's saved records, for live collaboration (see header). Records
// only — no Rentvine call — so it's cheap to hit every few seconds.
export async function GET(req: NextRequest) {
  const noAccess = await apiGuard(["accounting", "view"]);
  if (noAccess) return noAccess;
  if (!isFeatureEnabled("accounting")) return bad("Not found.", 404);
  if (!(await getAccess()).can("accounting")) return bad("Not found.", 404);
  const month = req.nextUrl.searchParams.get("month");
  if (!isMonthKey(month)) return bad("Pick a month.");
  const [records, unitRecords] = await Promise.all([listDrawRecords(month), listDrawUnitRecords(month)]);
  return NextResponse.json({ records, unitRecords });
}
