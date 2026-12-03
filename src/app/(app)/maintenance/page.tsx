import { requireFeature } from "@/config/features";
import { listWorkOrders } from "@/lib/work-orders-dashboard";
import { noteSummaries } from "@/lib/work-order-notes-db";
import { techAssignments } from "@/lib/work-order-tech-db";
import { listStaff } from "@/lib/staff";
import { prisma } from "@/lib/prisma";
import { buildPropertyChoices, listPropertyOptions } from "@/lib/property-options";
import { listActiveUnits } from "@/lib/rentvine-units";
import { MaintenanceView } from "./MaintenanceView";
import { NewWorkOrder } from "./NewWorkOrder";
import { requireAccess } from "@/lib/access/access";
import { assignableStaff, listUpcomingVisits } from "@/lib/wo-visits-db";
import { nextVisitByWo } from "@/lib/wo-visits";

export const dynamic = "force-dynamic";

// New work-order screen, side by side with /work-orders until it replaces it.
// Off unless FEATURE_MAINTENANCE=on.
export default async function MaintenancePage() {
  const access = await requireAccess("maintenance");
  requireFeature("maintenance");
  // Maintenance → Calendar (Admin → Access "Work order calendar").
  const canSeeCalendar = access.can("maintenance.schedule");
  const [rows, notes, techs, staff, properties, units, calendarStaff, upcoming] = await Promise.all([
    listWorkOrders(),
    noteSummaries(),
    techAssignments(),
    listStaff().catch(() => []),
    listPropertyOptions().catch(() => []),
    listActiveUnits(prisma),
    canSeeCalendar ? assignableStaff().catch(() => []) : Promise.resolve([]),
    canSeeCalendar ? listUpcomingVisits().catch(() => []) : Promise.resolve([]),
  ]);
  const schedule = canSeeCalendar ? {
        canEdit: access.can("maintenance.schedule", "edit"),
        staff: calendarStaff,
        next: nextVisitByWo(upcoming, Date.now()),
      } : undefined;
  const newWorkOrder = <NewWorkOrder choices={buildPropertyChoices(properties, units)} />;

  if (!rows) {
    return (
      <div className="mx-auto max-w-6xl">
        <h1 className="mb-6 text-2xl font-bold tracking-tight">Maintenance</h1>
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-10 text-center text-sm text-slate-400">
          Work orders haven&apos;t synced yet.
        </div>
      </div>
    );
  }

  // Server time, passed down so the KPIs/flags don't shift between the server
  // render and hydration.
  return <MaintenanceView rows={rows} now={Date.now()} notes={notes} staff={staff} techs={techs} actions={newWorkOrder} schedule={schedule} />;
}
