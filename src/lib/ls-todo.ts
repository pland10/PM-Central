// Monday meeting "+ LS task": the task someone asks for (who, due date, P1/P2/P3,
// what). LeadSimple's API can't create manual tasks, so it waits in PM Central
// (./ls-task-queue-db.ts) to be created in LeadSimple from the browser.

export const PRIORITIES = ["P1", "P2", "P3"] as const;
export type Priority = (typeof PRIORITIES)[number];

// Which LeadSimple deal the task goes on: the house's owner deal ("Rentvine
// Owners" pipeline), its tenant deal ("Rentvine Tenants"), or none.
export const LINK_TO = ["owner", "tenant", "none"] as const;
export type LinkTo = (typeof LINK_TO)[number];
export const LINK_LABEL: Record<LinkTo, string> = {
  owner: "Owner deal (Rentvine Owners)",
  tenant: "Tenant deal (Rentvine Tenants)",
  none: "No link",
};

export type TodoInput = { propertyId: string; userId: string; date: string; priority: Priority; what: string; linkTo: LinkTo };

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
  const linkTo = b.linkTo === undefined ? "owner" : b.linkTo;
  if (!LINK_TO.includes(linkTo as LinkTo)) return { error: "Pick what to link it to." };
  return { propertyId, userId, date: b.date, priority: b.priority as Priority, what, linkTo: linkTo as LinkTo };
}

// What to tell Claude in Chrome (logged into LeadSimple) to create the waiting
// tasks as manual LeadSimple tasks. `pageUrl` = Meetings → LS tasks.
export function claudeChromePrompt(pageUrl: string): string {
  return [
    `Create my waiting LeadSimple tasks from PM Central.`,
    ``,
    `1. Open ${pageUrl} — the tasks under "Waiting for LeadSimple".`,
    `2. Do them one at a time. Each task shows its description, who it's assigned to, the due date, the priority (P1, P2 or P3), the property, and "Link to".`,
    `   a) If "Link to" is "Owner deal (Rentvine Owners)" or "Tenant deal (Rentvine Tenants)": in LeadSimple, search the property address and open the deal for that property in that pipeline (Rentvine Owners or Rentvine Tenants). If there's more than one there, use the Active one; if that still leaves more than one, skip the task and tell me. Add the task from inside that deal (its Add Task / tasks section) so it's linked to the deal: description exactly as written, assigned to the person shown, the due date shown, and the priority flag shown. Save.`,
    `   b) If "Link to" is "No link", or the deal in (a) doesn't exist: on the Tasks page (https://app.leadsimple.com/v2/tasks) click Add Task: description as written plus " — <property address>" at the end, the person, the due date and the priority flag. Save.`,
    `3. Back in PM Central, click "Mark done" on that task before starting the next one.`,
    ``,
    `If the person or anything else doesn't match, skip that task (don't mark it done) and tell me. When you're finished, give me a short list of what you created and where (which deal, or standalone).`,
  ].join("\n");
}

// "JASPER: check the bills" assigned to someone else? If the text starts with a
// person's name (then ":" or " - ") and that isn't the person picked, say so —
// with who it probably should be. Prefixes that aren't anyone ("NOTE:") pass.
export function nameMismatch(
  what: string,
  userId: string,
  users: { id: string; name: string }[]
): { said: string; picked: string; suggest: string } | null {
  const m = /^\s*([a-z][a-z' ]{0,30}?)\s*(?::|\s[-–—])\s*/i.exec(what);
  if (!m) return null;
  const said = m[1].trim().toLowerCase().replace(/\s+/g, " ");
  const named = (u: { name: string }) => {
    const n = u.name.toLowerCase().replace(/\s+/g, " ").trim();
    return n === said || n.startsWith(`${said} `);
  };
  const matches = users.filter(named);
  if (matches.length === 0 || matches.some((u) => u.id === userId)) return null;
  const picked = users.find((u) => u.id === userId)?.name ?? "";
  const title = said.replace(/\b[a-z]/g, (c) => c.toUpperCase());
  return { said: title, picked, suggest: matches[0].id };
}
