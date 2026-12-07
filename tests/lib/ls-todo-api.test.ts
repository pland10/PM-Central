import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { jsonResponse, stubFetch } from "../helpers/fetch";
import { clearLsTodoCache, listLsUsers } from "@/lib/ls-todo-api";

const users = { data: [
  { id: "u-paul", name: "Paul Landman", email: "p@x.com" },
  { id: "2dab89cd-ab11-4943-83a9-7070315a2e94", name: "Catch-all", email: "c@x.com" },
  { id: "u-pam", name: "Pam Landman", email: "pm@x.com" },
], meta: { total_pages: 1 } };

beforeEach(() => {
  vi.stubEnv("LEADSIMPLE_API_KEY", "k");
  clearLsTodoCache();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("LeadSimple people to assign", () => {
  it("lists people to assign, sorted, without the catch-all account", async () => {
    stubFetch([[/\/rest\/users$/, jsonResponse(users)]]);
    expect(await listLsUsers()).toEqual([
      { id: "u-pam", name: "Pam Landman" },
      { id: "u-paul", name: "Paul Landman" },
    ]);
  });

});
