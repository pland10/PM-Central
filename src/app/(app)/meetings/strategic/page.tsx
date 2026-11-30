import { requireFeature } from "@/config/features";
import { isMeetingDate, meetingDateOptions, nestTopics, tuesdayOf } from "@/lib/meetings";
import { listStructureSafe, topicNotesForDate, topicPreviousNotes } from "@/lib/meeting-topics-db";
import { MeetingTabs } from "../MeetingTabs";
import { StrategicSheet, type StrategicSection } from "./StrategicSheet";
import { requireAccess, getAccess } from "@/lib/access/access";

// Tuesday strategic meeting: walk that week's admin-managed agenda (sections →
// topics), taking a dated note on each topic. Date defaults to this week's Tuesday.
export const dynamic = "force-dynamic";

export default async function StrategicMeetingPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  await requireAccess("meetings");
  requireFeature("meetings");
  const { date: raw } = await searchParams;
  const date = isMeetingDate(raw) ? raw : tuesdayOf(new Date());

  const [{ sections, topics }, notes, prior] = await Promise.all([
    listStructureSafe(date),
    topicNotesForDate(date).catch(() => ({}) as Record<number, string>),
    topicPreviousNotes(date).catch(() => ({}) as Record<number, { date: string; body: string }>),
  ]);

  const nested: StrategicSection[] = nestTopics(sections, topics).map((s) => ({
    id: s.id,
    title: s.title,
    topics: s.topics.map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      note: notes[t.id] ?? "",
      lastNote: prior[t.id] ?? null,
    })),
  }));

  const header = (
    <>
      <MeetingTabs active="strategic" />
      <div className="pt-4 pb-3">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Tuesday strategic meeting</h1>
        <p className="mt-1 text-sm text-slate-500">
          Walk the agenda, section by section, and capture where each topic stands. Notes are saved per meeting date.
        </p>
      </div>
    </>
  );

  return (
    <div className="mx-auto max-w-4xl">
      {/* key={date} remounts the sheet when the meeting date changes, so each
          date loads its own notes instead of carrying the prior date's edits. */}
      <StrategicSheet
        key={date}
        header={header}
        date={date}
        dateOptions={meetingDateOptions(new Date(), 2, 8)}
        sections={nested}
        canManage={(await getAccess()).can("admin", "edit")}
      />
    </div>
  );
}
