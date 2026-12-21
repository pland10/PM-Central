import { prisma } from "@/lib/prisma";
import { formatAddress } from "@/lib/format";
import { requireFeature } from "@/config/features";
import { isMeetingDate, meetingDateOptions, mondayOf, propertyPeople, splitMeetingGroups } from "@/lib/meetings";
import { getPropertyOrder, notesForDate, previousNotes, removedPropertyIds, woNeededForDate } from "@/lib/meetings-db";
import { MeetingSheet, type MeetingRow } from "./MeetingSheet";
import { MeetingTabs } from "./MeetingTabs";
import { getAccess, getDataView, requireAccess } from "@/lib/access/access";
import { pendingLsTaskCounts } from "@/lib/ls-task-queue-db";

// Monday tactical meeting: walk every house (Rental Units, then Squatter Watch),
// take a dated note on each. Date defaults to this week's Monday; ?date= picks a
// past meeting. See src/lib/meetings.ts.
export const dynamic = "force-dynamic";

export default async function MeetingsPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  await requireAccess("meetings");
  const view = await getDataView();
  requireFeature("meetings");
  const { date: raw } = await searchParams;
  const date = isMeetingDate(raw) ? raw : mondayOf(new Date());

  const [properties, removed, notes, prior, order, woNeeded] = await Promise.all([
    prisma.property.findMany({
      orderBy: { createdAt: "asc" },
      select: {
        id: true, name: true, street1: true, street2: true, city: true, state: true, zip: true, status: true, tags: true,
        // Owner + current tenants, listed under the address.
        portfolio: {
          select: { name: true, owners: { select: { contact: { select: { firstName: true, lastName: true, companyName: true } } } } },
        },
        units: {
          select: {
            leases: {
              where: { status: { in: ["active", "eviction"] } },
              select: {
                status: true,
                tenants: { select: { isPrimary: true, contact: { select: { firstName: true, lastName: true, companyName: true } } } },
              },
            },
          },
        },
      },
    }),
    removedPropertyIds().catch(() => new Set<string>()),
    notesForDate(date).catch(() => ({}) as Record<string, string>),
    previousNotes(date).catch(() => ({}) as Record<string, { date: string; body: string }>),
    getPropertyOrder().catch(() => ({}) as Record<string, number>),
    woNeededForDate(date).catch(() => new Set<string>()),
  ]);

  // Admin → Access: owner / tenant names only for people allowed to see them.
  const hidePeople = (pp: { owner: string | null; tenants: string[] }) => ({
    owner: view.ownerNames ? pp.owner : null,
    tenants: view.tenantNames ? pp.tenants : [],
  });
  const toRow = (p: (typeof properties)[number]): MeetingRow => {
    const label = p.name || p.street1;
    return {
      id: p.id,
      label,
      address: formatAddress(p),
      active: p.status === "active",
      tags: p.tags,
      sortKey: label,
      note: notes[p.id] ?? "",
      lastNote: prior[p.id] ?? null,
      woNeeded: woNeeded.has(p.id),
      ...hidePeople(propertyPeople(p)),
    };
  };

  const onSheet = properties.filter((p) => !removed.has(p.id)).map(toRow);
  const { rentals, squatterWatch } = splitMeetingGroups(onSheet, order);
  const removedRows = properties
    .filter((p) => removed.has(p.id))
    .map(toRow)
    .sort((a, b) => a.sortKey.toLowerCase().localeCompare(b.sortKey.toLowerCase()));

  const header = (
    <>
      <MeetingTabs active="tactical" />
      <div className="pt-4 pb-3">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Monday tactical meeting</h1>
        <p className="mt-1 text-sm text-slate-500">
          Walk every house and jot what&apos;s going on. Notes are saved per meeting date, so last week stays with you.
        </p>
      </div>
    </>
  );

  const canCreateLsTask = (await getAccess()).can("meetings", "edit");
  // Houses with LS tasks still waiting to be added in LeadSimple; the page
  // still works (just unmarked) if this can't be read.
  const lsPending = canCreateLsTask
    ? await pendingLsTaskCounts().catch((e) => {
        console.error("[meetings] LS task counts failed:", e instanceof Error ? e.message : e);
        return {};
      })
    : {};

  return (
    <div className="mx-auto max-w-4xl">
      {/* key={date} remounts the sheet when the meeting date changes, so each
          date loads its own notes instead of carrying the prior date's edits. */}
      <MeetingSheet
        key={date}
        header={header}
        date={date}
        dateOptions={meetingDateOptions(new Date(), 1, 8)}
        rentals={rentals}
        squatterWatch={squatterWatch}
        removed={removedRows}
        canCreateLsTask={canCreateLsTask}
        lsPending={lsPending}
        loadedAt={Date.now()}
      />
    </div>
  );
}
