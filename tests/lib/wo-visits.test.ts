import { describe, expect, it } from "vitest";
import {
  etToUtcIso,
  etDateOf,
  etTimeOf,
  weekStartET,
  weekDays,
  parseVisitInput,
  showVisitFor,
  nextVisitByWo,
  whenLabel,
} from "@/lib/wo-visits";

describe("Eastern-time helpers", () => {
  it("turns a New York date + time into UTC, across DST", () => {
    expect(etToUtcIso("2026-12-04", "09:30")).toBe("2026-12-04T14:30:00.000Z"); // EST (UTC-5)
    expect(etToUtcIso("2026-07-01", "09:30")).toBe("2026-07-01T13:30:00.000Z"); // EDT (UTC-4)
  });

  it("reads the New York date and time back", () => {
    expect(etDateOf("2026-12-05T02:00:00.000Z")).toBe("2026-12-04"); // 9pm the day before
    expect(etTimeOf("2026-12-04T14:30:00.000Z")).toBe("09:30");
  });

  it("weeks start Monday", () => {
    expect(weekStartET(new Date("2026-12-03T15:00:00Z"))).toBe("2026-11-30"); // Thursday → Monday
    expect(weekStartET(new Date("2026-12-06T15:00:00Z"))).toBe("2026-11-30"); // Sunday → same week
    expect(weekDays("2026-11-30")).toEqual([
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-05",
      "2026-12-06",
    ]);
  });
});

describe("parseVisitInput", () => {
  const staff = ["jasper@pmi.com", "pam@pmi.com"];
  const ok = { woId: "wo1", assignees: ["Jasper@pmi.com", "pam@pmi.com"], date: "2026-12-04", start: "09:00", end: "11:30", note: " bring ladder " };

  it("accepts a work order, people from the list and a time range", () => {
    expect(parseVisitInput(ok, staff)).toEqual({
      woId: "wo1",
      assignees: ["jasper@pmi.com", "pam@pmi.com"],
      startAt: "2026-12-04T14:00:00.000Z",
      endAt: "2026-12-04T16:30:00.000Z",
      note: "bring ladder",
    });
  });

  it("rejects bad input with a reason", () => {
    expect(parseVisitInput({ ...ok, woId: "" }, staff)).toEqual({ error: "Pick a work order." });
    expect(parseVisitInput({ ...ok, assignees: [] }, staff)).toEqual({ error: "Pick at least one person." });
    expect(parseVisitInput({ ...ok, assignees: ["stranger@x.com"] }, staff)).toEqual({ error: "Pick people from the list." });
    expect(parseVisitInput({ ...ok, date: "12/4" }, staff)).toEqual({ error: "Pick a date." });
    expect(parseVisitInput({ ...ok, start: "25:00" }, staff)).toEqual({ error: "Pick a start and end time." });
    expect(parseVisitInput({ ...ok, end: "08:00" }, staff)).toEqual({ error: "The end time must be after the start." });
  });
});

describe("showVisitFor (which work orders appear on the calendar)", () => {
  const now = Date.parse("2026-12-03T12:00:00Z");
  const wo = (o: Partial<{ terminal: boolean; stage: string; closedAt: string | null; rvStatus: string }>) => ({
    terminal: false,
    stage: "Work Scheduled",
    closedAt: null,
    rvStatus: "Open",
    ...o,
  });

  it("shows open and on-hold work orders", () => {
    expect(showVisitFor(wo({}), now)).toBe(true);
    expect(showVisitFor(wo({ rvStatus: "On Hold" }), now)).toBe(true);
  });

  it("shows ones closed in the last 30 days, not older", () => {
    expect(showVisitFor(wo({ terminal: true, stage: "Completed", closedAt: "2026-11-20T00:00:00Z" }), now)).toBe(true);
    expect(showVisitFor(wo({ terminal: true, stage: "Completed", closedAt: "2026-10-01T00:00:00Z" }), now)).toBe(false);
  });

  it("hides cancelled ones", () => {
    expect(showVisitFor(wo({ terminal: true, stage: "Cancelled", closedAt: "2026-12-01T00:00:00Z" }), now)).toBe(false);
    expect(showVisitFor(wo({ rvStatus: "Cancelled" }), now)).toBe(false);
  });

  it("shows a visit whose work order isn't in the list (yet)", () => {
    expect(showVisitFor(null, now)).toBe(true);
  });
});

describe("nextVisitByWo (the Scheduled column)", () => {
  const now = Date.parse("2026-12-03T15:00:00Z");
  const v = (id: number, woId: string, startAt: string, endAt: string, assignees = ["a@x.com"]) => ({
    id, woId, woNumber: woId, assignees, startAt, endAt, note: "", createdBy: "",
  });

  it("picks each work order's earliest visit that hasn't ended, and counts the rest", () => {
    const next = nextVisitByWo(
      [
        v(1, "wo1", "2026-12-01T14:00:00Z", "2026-12-01T15:00:00Z"), // over
        v(2, "wo1", "2026-12-08T14:00:00Z", "2026-12-08T15:00:00Z"),
        v(3, "wo1", "2026-12-04T14:00:00Z", "2026-12-04T15:00:00Z", ["b@x.com"]),
        v(4, "wo2", "2026-12-03T14:00:00Z", "2026-12-03T16:00:00Z"), // happening now
      ],
      now
    );
    expect(next.wo1).toMatchObject({ id: 3, startAt: "2026-12-04T14:00:00Z", assignees: ["b@x.com"], more: 1 });
    expect(next.wo2).toMatchObject({ id: 4, startAt: "2026-12-03T14:00:00Z", more: 0 });
  });

  it("labels the time in New York", () => {
    expect(whenLabel("2026-12-04T14:00:00.000Z")).toBe("Fri, Dec 4 · 9:00 AM");
  });
});
