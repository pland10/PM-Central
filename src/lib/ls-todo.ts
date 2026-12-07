// Monday meeting → LeadSimple "ToDo Task". LeadSimple's API can't create plain
// tasks (/tasks is read-only), so this creates a process of the "ToDo Task"
// type — it comes with its own to-dos, assigned and due like the process.
// Priority goes in the name ("[P1] …", the team's convention). The API can't
// link a process to a property, so the address is in the name and the notes.
// Pure helpers here; the API calls are ./ls-todo-api.ts.

export const PRIORITIES = ["P1", "P2", "P3"] as const;
export type Priority = (typeof PRIORITIES)[number];

export function todoName(priority: Priority, address: string, what: string): string {
  const first = what.trim().split("\n")[0].trim();
  const name = `[${priority}] ${address.trim()}${first ? ` — ${first}` : ""}`;
  return name.length > 180 ? `${name.slice(0, 179)}…` : name;
}

export function todoComments(t: { meetingDate: string; address: string; what: string; by: string }): string {
  return `Property: ${t.address}\nFrom the Monday tactical meeting (${t.meetingDate}), created in PM Central by ${t.by}.\n\n${t.what.trim()}`;
}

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
