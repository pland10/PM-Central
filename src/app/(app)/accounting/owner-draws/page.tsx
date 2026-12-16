import { notFound } from "next/navigation";
import { requireFeature } from "@/config/features";
import { buildDrawRows, isMonthKey, monthKeyET, prevMonthKey } from "@/lib/owner-draws";
import { listDrawMonths, listDrawRecords, listDrawUnitRecords } from "@/lib/owner-draws-db";
import { loadOwnerDrawData } from "@/lib/owner-draws-rentvine";
import { ownerDrawNoteSummaries } from "@/lib/owner-draw-notes-db";
import { AccountingTabs } from "../AccountingTabs";
import { LiveStatus } from "./LiveStatus";
import { OwnerDraws } from "./OwnerDraws";
import { requireAccess, getAccess, getDataView } from "@/lib/access/access";
import { loadDrawPayments } from "@/lib/owner-draw-payments-db";
import { loadDrawUnits } from "@/lib/owner-draw-units-db";

// Accounting → Owner Draws: the monthly owner payout sheet. Balance, reserve
// and unpaid bills come live from Rentvine for the current month (editable per
// month); past months show what was saved/approved then. See src/lib/owner-draws.ts.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function OwnerDrawsPage({ searchParams }: { searchParams: Promise<{ month?: string; refresh?: string }> }) {
  await requireAccess("accounting");
  requireFeature("accounting");
  if (!(await getAccess()).can("accounting")) notFound();

  const thisMonth = monthKeyET();
  const params = await searchParams;
  const asked = params.month;
  const month = isMonthKey(asked) && asked <= thisMonth ? asked : thisMonth;
  const isCurrent = month === thisMonth;
  // Payments received per owner (tenant money: only for people who may see it).
  const dataView = await getDataView();

  const [live, records, previous, savedMonths, noteSummaries, payments, units, unitRecords] = await Promise.all([
    isCurrent ? loadOwnerDrawData(undefined, { fresh: params.refresh === "1", units: true }) : Promise.resolve(null),
    listDrawRecords(month),
    listDrawRecords(prevMonthKey(month)),
    listDrawMonths(),
    ownerDrawNoteSummaries(),
    dataView.tenantMoney
      ? loadDrawPayments(month, { includeOlderPending: isCurrent, tenantNames: dataView.tenantNames })
      : Promise.resolve(undefined),
    loadDrawUnits(),
    listDrawUnitRecords(month).catch(() => []),
  ]);

  const rows = buildDrawRows({
    live: live?.ok ? live.portfolios : null,
    bills: live?.ok ? live.bills : new Map(),
    records,
    previous,
  });
  const months = [...new Set([thisMonth, prevMonthKey(thisMonth), ...savedMonths])].sort().reverse();
  const rentvineAccount = (process.env.RENTVINE_SUBDOMAIN || process.env.RENTVINE_ACCOUNT || "pmilighthouse").trim();

  return (
    <div>
      <h1 className="text-lg font-semibold text-ink">Accounting</h1>
      <AccountingTabs />
      {live && (
        <LiveStatus
          live={
            live.ok
              ? { ok: true, asOf: live.asOf, stale: live.stale, staleReason: live.staleReason }
              : { ok: false, error: live.error }
          }
        />
      )}
      <OwnerDraws
        key={month}
        month={month}
        months={months}
        isCurrent={isCurrent}
        initialRows={rows}
        canApprove={(await getAccess()).can("accounting.approve", "edit")}
        rentvineAccount={rentvineAccount}
        noteSummaries={noteSummaries}
        payments={payments}
        units={units}
        unitCash={live?.ok ? live.unitCash : undefined}
        unitReserves={live?.ok ? live.unitReserves : undefined}
        unitError={live?.ok ? live.unitError : undefined}
        unitRecords={unitRecords}
      />
    </div>
  );
}
