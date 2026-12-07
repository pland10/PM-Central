import { headers } from "next/headers";
import { requireFeature } from "@/config/features";
import { getAccess, requireAccess } from "@/lib/access/access";
import { listLsTasks } from "@/lib/ls-task-queue-db";
import { MeetingTabs } from "../MeetingTabs";
import { LsTasksBoard } from "./LsTasksBoard";

// Meetings → LS tasks: the "+ LS task" requests waiting to be created in
// LeadSimple (its API can't create manual tasks — Claude in Chrome adds them
// from the browser and marks them done here). See src/lib/ls-task-queue-db.ts.
export const dynamic = "force-dynamic";

export default async function LsTasksPage() {
  await requireAccess("meetings");
  requireFeature("meetings");
  const canEdit = (await getAccess()).can("meetings", "edit");
  const { pending, done } = await listLsTasks().catch(() => ({ pending: [], done: [] }));
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "pmilighthouse.app";
  const proto = h.get("x-forwarded-proto") ?? "https";
  return (
    <div className="mx-auto max-w-4xl">
      <MeetingTabs active="ls-tasks" />
      <h1 className="mb-3 text-lg font-semibold text-ink">LeadSimple tasks</h1>
      <LsTasksBoard pending={pending} done={done} canEdit={canEdit} pageUrl={`${proto}://${host}/meetings/ls-tasks`} />
    </div>
  );
}
