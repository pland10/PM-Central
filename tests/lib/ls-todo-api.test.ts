import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { jsonResponse, stubFetch } from "../helpers/fetch";
import { clearLsTodoCache, createTodoTask, listLsUsers } from "@/lib/ls-todo-api";

const users = { data: [
  { id: "u-paul", name: "Paul Landman", email: "p@x.com" },
  { id: "2dab89cd-ab11-4943-83a9-7070315a2e94", name: "Catch-all", email: "c@x.com" },
  { id: "u-pam", name: "Pam Landman", email: "pm@x.com" },
], meta: { total_pages: 1 } };
const types = { data: [{ id: "t-other", name: "Email FollowUp" }, { id: "t-todo", name: "ToDo Task " }] };
const stages = { data: [{ id: "s-done", name: "Complete", status: "completed" }, { id: "s-active", name: "Active", status: "working" }] };

beforeEach(() => {
  vi.stubEnv("LEADSIMPLE_API_KEY", "k");
  clearLsTodoCache();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("LeadSimple ToDo Task API", () => {
  it("lists people to assign, sorted, without the catch-all account", async () => {
    stubFetch([[/\/rest\/users$/, jsonResponse(users)]]);
    expect(await listLsUsers()).toEqual([
      { id: "u-pam", name: "Pam Landman" },
      { id: "u-paul", name: "Paul Landman" },
    ]);
  });

  it("creates a ToDo Task process in the working stage, assigned and due 5pm New York", async () => {
    const fetchMock = stubFetch([
      [/\/rest\/process_types$/, jsonResponse(types)],
      [/\/rest\/process_types\/t-todo\/stages$/, jsonResponse(stages)],
      [/\/rest\/processes$/, jsonResponse({ data: { id: "pr1", link: "https://app.leadsimple.com/processes/pr1" } }, { status: 201 })],
    ]);
    const r = await createTodoTask({ name: "[P1] 12 Oak Ave — Fix gutter", comments: "notes", userId: "u-paul", date: "2026-12-10" });
    expect(r).toEqual({ ok: true, id: "pr1", link: "https://app.leadsimple.com/processes/pr1" });
    const post = fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === "POST")!;
    expect(JSON.parse(String((post[1] as RequestInit).body))).toEqual({
      process: {
        process_type_id: "t-todo",
        stage_id: "s-active",
        name: "[P1] 12 Oak Ave — Fix gutter",
        comments: "notes",
        user_id: "u-paul",
        due_at: "2026-12-10T22:00:00.000Z",
      },
    });
  });

  it("never retries the create (a retry could make a duplicate)", async () => {
    const fetchMock = stubFetch([
      [/\/rest\/process_types$/, jsonResponse(types)],
      [/\/rest\/process_types\/t-todo\/stages$/, jsonResponse(stages)],
      [/\/rest\/processes$/, jsonResponse({ error: "boom" }, { status: 500 })],
    ]);
    const r = await createTodoTask({ name: "x", comments: "", userId: "u-paul", date: "2026-12-10" });
    expect(r).toMatchObject({ ok: false });
    expect(fetchMock.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === "POST")).toHaveLength(1);
  });

  it("says so when there's no ToDo Task type or no API key", async () => {
    stubFetch([[/\/rest\/process_types$/, jsonResponse({ data: [] })]]);
    expect(await createTodoTask({ name: "x", comments: "", userId: "u", date: "2026-12-10" })).toMatchObject({ ok: false, error: expect.stringMatching(/ToDo Task/) });
    vi.stubEnv("LEADSIMPLE_API_KEY", "");
    vi.stubEnv("LS_API_KEY", "");
    expect(await createTodoTask({ name: "x", comments: "", userId: "u", date: "2026-12-10" })).toMatchObject({ ok: false, error: expect.stringMatching(/LEADSIMPLE_API_KEY/) });
  });
});
