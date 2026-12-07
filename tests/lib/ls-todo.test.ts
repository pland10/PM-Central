import { describe, expect, it } from "vitest";
import { parseTodoInput, todoComments, todoName } from "@/lib/ls-todo";

describe("LeadSimple ToDo Task from the meeting", () => {
  it("names it [P#] address — first line of what", () => {
    expect(todoName("P1", "12 Oak Ave", "Fix the gutter\nand check the downspout")).toBe("[P1] 12 Oak Ave — Fix the gutter");
    expect(todoName("P3", "12 Oak Ave", "")).toBe("[P3] 12 Oak Ave");
    expect(todoName("P2", "12 Oak Ave", "x".repeat(300)).length).toBeLessThanOrEqual(180);
  });

  it("checks who, when, priority and what", () => {
    const users = ["u1", "u2"];
    const ok = { propertyId: "p1", userId: "u1", date: "2026-12-10", priority: "P2", what: " Fix gutter " };
    expect(parseTodoInput(ok, users)).toEqual({ propertyId: "p1", userId: "u1", date: "2026-12-10", priority: "P2", what: "Fix gutter" });
    expect(parseTodoInput({ ...ok, propertyId: "" }, users)).toEqual({ error: "Missing property." });
    expect(parseTodoInput({ ...ok, userId: "zz" }, users)).toEqual({ error: "Pick who it's for." });
    expect(parseTodoInput({ ...ok, date: "12/10" }, users)).toEqual({ error: "Pick a due date." });
    expect(parseTodoInput({ ...ok, priority: "P4" }, users)).toEqual({ error: "Pick P1, P2 or P3." });
    expect(parseTodoInput({ ...ok, what: "  " }, users)).toEqual({ error: "Say what the task is." });
  });

  it("puts the full details in the process notes", () => {
    expect(todoComments({ meetingDate: "2026-12-07", address: "12 Oak Ave, Huntington, NY", what: "Fix gutter\nCall vendor", by: "Paul" })).toBe(
      "Property: 12 Oak Ave, Huntington, NY\nFrom the Monday tactical meeting (2026-12-07), created in PM Central by Paul.\n\nFix gutter\nCall vendor"
    );
  });
});
