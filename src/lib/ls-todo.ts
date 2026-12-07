// Monday meeting "+ LS task": the task someone asks for (who, due date, P1/P2/P3,
// what). LeadSimple's API can't create manual tasks, so it waits in PM Central
// (./ls-task-queue-db.ts) to be created in LeadSimple from the browser.

export const PRIORITIES = ["P1", "P2", "P3"] as const;
export type Priority = (typeof PRIORITIES)[number];

export type TodoInput = { propertyId: string; userId: string; date: string; priority: Priority; what: string };

const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

export function parseTodoInput(b: Record<string, unknown>, userIds: string[]): TodoInput | { error: string } {
  const propertyId = typeof b.propertyId === "string" ? b.propertyId.trim() : "";
  if (!propertyId) return { error: "Missing property." };
  const userId = typeof b.userId === "string" ? b.userId : "";
  if (!userIds.includes(userId)) return { error: "Pick who it's for." };
  if (!isDate(b.date)) return { error: "Pick a due date." };
  if (!PRIORITIES.includes(b.priority as Priority)) return { error: "Pick P1, P2 or P3." };
  const what = typeof b.what === "string" ? b.what.trim().slice(0, 2000) : "";
  if (!what) return { error: "Say what the task is." };
  return { propertyId, userId, date: b.date, priority: b.priority as Priority, what };
}

// What to tell Claude in Chrome (logged into LeadSimple) to create the waiting
// tasks as manual LeadSimple tasks. `pageUrl` = Meetings → LS tasks.
export function claudeChromePrompt(pageUrl: string): string {
  return [
    `Create my waiting LeadSimple tasks from PM Central.`,
    ``,
    `1. Open ${pageUrl} — the tasks under "Waiting for LeadSimple".`,
    `2. Do them one at a time. For each, in LeadSimple (https://app.leadsimple.com/v2/tasks) click Add Task and fill in:`,
    `   - Description: the task text exactly as written.`,
    `   - Assigned to: the person shown.`,
    `   - Due date: the date shown.`,
    `   - Priority: the flag shown (P1, P2 or P3).`,
    `   - Related record: search the property address and pick that property's deal. If there's no deal for it, leave it blank and add " — <property address>" to the end of the description.`,
    `   Save the task.`,
    `3. Back in PM Central, click "Mark done" on that task before starting the next one.`,
    ``,
    `If the person or anything else doesn't match, skip that task (don't mark it done) and tell me. When you're finished, give me a short list of what you created.`,
  ].join("\n");
}
