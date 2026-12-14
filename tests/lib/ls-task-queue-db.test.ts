import { beforeEach, describe, expect, it, vi } from "vitest";
import { routeQueries } from "../helpers/sql";

vi.mock("@/lib/prisma", () => ({ prisma: { $queryRaw: vi.fn(), $executeRawUnsafe: vi.fn() } }));

import { prisma } from "@/lib/prisma";
import { pendingLsTaskCounts } from "@/lib/ls-task-queue-db";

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
