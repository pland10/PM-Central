import { describe, expect, it, vi } from "vitest";

const executeRaw = vi.fn(async (..._a: unknown[]) => 1);
vi.mock("@/lib/prisma", () => ({ prisma: { $executeRaw: (...a: unknown[]) => executeRaw(...a), $executeRawUnsafe: vi.fn(async () => 0) } }));

import { claimInbound } from "@/lib/note-reply-db";

describe("claimInbound", () => {
  it("takes back a claim left unfinished (the handler died mid-way, e.g. a timeout) so Resend's retry is handled", async () => {
    await claimInbound("em_1", "tok", "paul@pmilighthouse.com");
    const sql = (executeRaw.mock.calls.at(-1)![0] as { sql: string }).sql;
    expect(sql).toMatch(/outcome LIKE 'rejected%'/);
    expect(sql).toMatch(/outcome IS NULL AND note_reply_inbox\.received_at < now\(\) - interval '5 minutes'/);
  });
});
