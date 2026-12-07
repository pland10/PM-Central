import { describe, expect, it } from "vitest";
import { parseTodoInput } from "@/lib/ls-todo";

describe("LeadSimple task from the meeting", () => {
  it("checks who, when, priority and what", () => {
    const users = ["u1", "u2"];
    const ok = { propertyId: "p1", userId: "u1", date: "2026-12-10", priority: "P2", what: " Fix gutter " };
    // Linked to the owner deal unless asked otherwise.
    expect(parseTodoInput(ok, users)).toEqual({ propertyId: "p1", userId: "u1", date: "2026-12-10", priority: "P2", what: "Fix gutter", linkTo: "owner" });
    expect(parseTodoInput({ ...ok, linkTo: "tenant" }, users)).toMatchObject({ linkTo: "tenant" });
    expect(parseTodoInput({ ...ok, linkTo: "none" }, users)).toMatchObject({ linkTo: "none" });
    expect(parseTodoInput({ ...ok, linkTo: "boss" }, users)).toEqual({ error: "Pick what to link it to." });
    expect(parseTodoInput({ ...ok, propertyId: "" }, users)).toEqual({ error: "Missing property." });
    expect(parseTodoInput({ ...ok, userId: "zz" }, users)).toEqual({ error: "Pick who it's for." });
    expect(parseTodoInput({ ...ok, date: "12/10" }, users)).toEqual({ error: "Pick a due date." });
    expect(parseTodoInput({ ...ok, priority: "P4" }, users)).toEqual({ error: "Pick P1, P2 or P3." });
    expect(parseTodoInput({ ...ok, what: "  " }, users)).toEqual({ error: "Say what the task is." });
  });

});

import { nameMismatch } from "@/lib/ls-todo";

describe("nameMismatch (text says JASPER: but it's assigned to someone else)", () => {
  const users = [
    { id: "j", name: "Jasper Jed Belen" },
    { id: "r", name: "John Ray 2 Belen" },
    { id: "p", name: "Pam Landman" },
  ];
  it("flags a name prefix that's another person", () => {
    expect(nameMismatch("JASPER: Please check the bills", "r", users)).toEqual({ said: "Jasper", picked: "John Ray 2 Belen", suggest: "j" });
    expect(nameMismatch("john ray - call the vendor", "p", users)).toMatchObject({ said: "John Ray", suggest: "r" });
  });
  it("is fine when the prefix is the person picked, or not a person at all", () => {
    expect(nameMismatch("Jasper: Please check the bills", "j", users)).toBeNull();
    expect(nameMismatch("NOTE: roof inspection Friday", "r", users)).toBeNull();
    expect(nameMismatch("Fix the gutter", "r", users)).toBeNull();
    expect(nameMismatch("Pam to call the tenant", "r", users)).toBeNull(); // no "Name:" prefix
  });
});
