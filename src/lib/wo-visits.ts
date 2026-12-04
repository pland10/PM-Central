// Work order calendar (Maintenance → Calendar): a work order is assigned to one
// or more people for a time slot (a "visit"); the calendar is built from those.
// Separate from the main Calendar. Who may see / schedule is the
// "maintenance.schedule" area in Admin → Access. Pure helpers here (client-safe);
// storage is ./wo-visits-db.ts. Times are entered and shown in New York time.

export type Visit = {
  id: number;
  woId: string; // LeadSimple process id, or "pmc:<number>" for a just-created WO
  woNumber: string;
  assignees: string[]; // lower-cased emails of PM Central users
  startAt: string; // ISO (UTC)
  endAt: string; // ISO (UTC)
  note: string;
  createdBy: string;
};

const TZ = "America/New_York";
const DAY = 86_400_000;

function parts(d: Date) {
  const p = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const get = (t: string) => p.find((x) => x.type === t)?.value ?? "00";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}` };
}

export const etDateOf = (iso: string) => parts(new Date(iso)).date;
export const etTimeOf = (iso: string) => parts(new Date(iso)).time;

// A New York wall-clock date + "HH:MM" → UTC ISO (handles DST).
export function etToUtcIso(date: string, time: string): string {
  const guess = Date.parse(`${date}T${time}:00Z`);
  // How far New York is behind UTC at that moment (4 or 5 hours).
  const seen = parts(new Date(guess));
  const offset = Date.parse(`${seen.date}T${seen.time}:00Z`) - guess;
  const fixed = guess - offset;
  // Re-check across a DST change.
  const seen2 = parts(new Date(fixed));
  const offset2 = Date.parse(`${seen2.date}T${seen2.time}:00Z`) - fixed;
  return new Date(guess - offset2).toISOString();
}

const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);

// Monday of the New York week containing `now`.
export function weekStartET(now: Date = new Date()): string {
  const today = parts(now).date;
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(today, -((dow + 6) % 7));
}

export const weekDays = (monday: string) => Array.from({ length: 7 }, (_, i) => addDays(monday, i));
export const shiftWeek = (monday: string, weeks: number) => addDays(monday, weeks * 7);

const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const isTime = (v: unknown): v is string => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

export type VisitInput = { woId: string; assignees: string[]; startAt: string; endAt: string; note: string };

// A schedule request from the form → the visit to save, or why it can't be.
// `staffEmails` = the people who may be assigned.
export function parseVisitInput(b: Record<string, unknown>, staffEmails: string[]): VisitInput | { error: string } {
  const woId = typeof b.woId === "string" ? b.woId.trim() : "";
  if (!woId || woId.length > 80) return { error: "Pick a work order." };
  const known = new Set(staffEmails.map((e) => e.toLowerCase()));
  const raw = Array.isArray(b.assignees) ? b.assignees : [];
  const assignees = [...new Set(raw.filter((e): e is string => typeof e === "string").map((e) => e.trim().toLowerCase()))];
  if (assignees.length === 0) return { error: "Pick at least one person." };
  if (assignees.some((e) => !known.has(e))) return { error: "Pick people from the list." };
  if (!isDate(b.date)) return { error: "Pick a date." };
  if (!isTime(b.start) || !isTime(b.end)) return { error: "Pick a start and end time." };
  if (b.end <= b.start) return { error: "The end time must be after the start." };
  const note = typeof b.note === "string" ? b.note.trim().slice(0, 1000) : "";
  return { woId, assignees, startAt: etToUtcIso(b.date, b.start), endAt: etToUtcIso(b.date, b.end), note };
}

// Which work orders' visits show: open / pending / on hold, plus ones closed in
// the last 30 days; never cancelled. A visit whose work order isn't in the list
// (e.g. it just synced away) still shows.
export const RECENTLY_CLOSED_DAYS = 30;
export function showVisitFor(
  wo: { terminal: boolean; stage: string; closedAt: string | null; rvStatus: string } | null,
  now: number
): boolean {
  if (!wo) return true;
  if (/cancel/i.test(wo.stage) || /cancel/i.test(wo.rvStatus)) return false;
  if (!wo.terminal) return true;
  const closed = wo.closedAt ? Date.parse(wo.closedAt) : NaN;
  return Number.isFinite(closed) && closed >= now - RECENTLY_CLOSED_DAYS * DAY;
}

// "9:00 AM"
export function timeLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: TZ });
}

// The Work orders tab's "Scheduled" column: each work order's next visit (the
// earliest one that hasn't ended) and how many more come after it.
// `id` + `note` so the Work orders tab can open this visit for editing.
export type NextVisit = { id: number; startAt: string; endAt: string; assignees: string[]; note: string; more: number };
export function nextVisitByWo(visits: Visit[], now: number): Record<string, NextVisit> {
  const out: Record<string, NextVisit> = {};
  const upcoming = visits.filter((v) => Date.parse(v.endAt) > now).sort((a, b) => a.startAt.localeCompare(b.startAt));
  for (const v of upcoming) {
    const cur = out[v.woId];
    if (cur) cur.more++;
    else out[v.woId] = { id: v.id, startAt: v.startAt, endAt: v.endAt, assignees: v.assignees, note: v.note, more: 0 };
  }
  return out;
}

// "Fri, Dec 4 · 9:00 AM"
export function whenLabel(iso: string): string {
  const day = new Date(iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: TZ });
  return `${day} · ${timeLabel(iso)}`;
}
