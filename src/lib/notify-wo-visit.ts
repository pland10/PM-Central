import { hasCategory } from "@/lib/notification-prefs-db";
import { sendPushToUser } from "@/lib/push-send";
import { timeLabel, whenLabel, type Visit } from "@/lib/wo-visits";

// Work order calendar: push a notification to people put on a visit.
//   - new visit → everyone on it ("You're scheduled");
//   - edited → people newly added ("You're scheduled"), and the people already
//     on it only if the time changed ("Visit moved").
// Never the person who made the change; only people who opted into "Work
// orders assigned to me" (wo_assigned). Best-effort: never throws, so a push
// failure can't break the save.

export async function notifyVisitPeople(opts: {
  visit: Visit;
  before: Visit | null;
  byEmail: string | null;
}): Promise<{ notified: string[] }> {
  const { visit, before } = opts;
  const by = opts.byEmail?.trim().toLowerCase() ?? null;
  const had = new Set(before?.assignees ?? []);
  const moved = !!before && (before.startAt !== visit.startAt || before.endAt !== visit.endAt);
  const when = `${whenLabel(visit.startAt)} – ${timeLabel(visit.endAt)}`;
  const notified: string[] = [];
  try {
    for (const raw of visit.assignees) {
      const email = raw.trim().toLowerCase();
      if (!email || email === by) continue;
      const isNew = !had.has(email);
      if (!isNew && !moved) continue;
      if (!(await hasCategory(email, "wo_assigned"))) continue;
      await sendPushToUser(null, email, {
        title: `${isNew ? "You're scheduled" : "Visit moved"}: WO #${visit.woNumber}`,
        body: when,
        url: "/maintenance",
        tag: `wo_visit:${visit.id}`,
      });
      notified.push(email);
    }
  } catch (e) {
    console.error("[notify] wo_visit failed:", e);
    return { notified: [] };
  }
  return { notified };
}
