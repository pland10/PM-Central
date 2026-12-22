import { beforeEach, describe, expect, it, vi } from "vitest";
import { routeQueries, sqlOf } from "../helpers/sql";

vi.mock("@/lib/prisma", () => ({ prisma: { $queryRaw: vi.fn(), $executeRawUnsafe: vi.fn() } }));

import { prisma } from "@/lib/prisma";
import { findWaitingDuplicate, pendingLsTaskCounts } from "@/lib/ls-task-queue-db";

const queryRaw = vi.mocked(prisma.$queryRaw);

beforeEach(() => {
  vi.mocked(prisma.$executeRawUnsafe).mockResolvedValue(0);
});

describe("pendingLsTaskCounts", () => {
  it("counts each house's tasks not yet added in LeadSimple", async () => {
    queryRaw.mockImplementation(
      routeQueries([[/FROM ls_task_queue WHERE done_at IS NULL GROUP BY property_id/, [{ property_id: "a", n: 2 }, { property_id: "b", n: 1 }]]]) as never
    );
    expect(await pendingLsTaskCounts()).toEqual({ a: 2, b: 1 });
  });
});

describe("findWaitingDuplicate", () => {
  it("finds a waiting task for the same house and person with the same text (ignoring case and spaces)", async () => {
    queryRaw.mockImplementation(
      routeQueries([[/FROM ls_task_queue\s+WHERE done_at IS NULL AND property_id/, [{ id: 9, property_id: "p1", property_label: "x", property_address: "", what: "Fix gutter", assignee_id: "u1", assignee_name: "Pam", due_date: "2026-12-28", priority: "P2", link_to: "owner", meeting_date: null, created_by: null, created_at: new Date(), done_at: null, done_by: null }]]]) as never
    );
    expect(await findWaitingDuplicate("p1", "u1", "fix  GUTTER")).toMatchObject({ id: 9, dueDate: "2026-12-28" });
    const sql = (queryRaw.mock.calls.at(-1)![0] as unknown as { values: unknown[] }).values;
    expect(sql).toEqual(["p1", "u1", "fix gutter"]);
    // Same squeeze of spaces on the stored text, in Postgres.
    expect(sqlOf(queryRaw.mock.calls.at(-1)![0])).toContain("lower(regexp_replace(btrim(what), '[[:space:]]+', ' ', 'g'))");
  });

  it("null when there's none", async () => {
    queryRaw.mockImplementation(routeQueries([[/FROM ls_task_queue/, []]]) as never);
    expect(await findWaitingDuplicate("p1", "u1", "Fix gutter")).toBeNull();
  });
});
