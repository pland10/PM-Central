import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { apiGuard } from "@/lib/access/access";
import { getCurrentUser } from "@/lib/auth/supabase-server";
import { formatAddress } from "@/lib/format";
import { parseTodoInput } from "@/lib/ls-todo";
import { listLsUsers } from "@/lib/ls-todo-api";
import { deleteLsTask, enqueueLsTask, findWaitingDuplicate, listLsTasks, setLsTaskDone, updateLsTask } from "@/lib/ls-task-queue-db";

// Monday meeting "+ LS task". LeadSimple's API can't create manual tasks, so
// tasks wait here (src/lib/ls-task-queue-db.ts) until they're created in
// LeadSimple from the browser — Meetings → LS tasks — and marked done.
//   GET              → the LeadSimple people a task can be assigned to   (meetings view)
//   GET ?queue=1     → { pending, done }                                  (meetings view)
//   POST { propertyId, userId, date, priority, what, meetingDate? } → add  (meetings edit)
//   PATCH { id, done } → mark created in LeadSimple (or undo)            (meetings edit)
//   PATCH { id, userId, date, priority, what, linkTo } → edit a waiting one (meetings edit)
//   DELETE ?id=      → drop a waiting task                                (meetings edit)
export const dynamic = "force-dynamic";

const who = async () => {
  const u = await getCurrentUser();
  return u?.name || u?.email || "PM Central";
};

export async function GET(req: NextRequest) {
  const noAccess = await apiGuard(["meetings", "view"]);
  if (noAccess) return noAccess;
  try {
    if (req.nextUrl.searchParams.get("queue")) return NextResponse.json(await listLsTasks());
    return NextResponse.json({ users: await listLsUsers() });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't load." }, { status: 502 });
  }
}

export async function POST(req: NextRequest) {
  const noAccess = await apiGuard(["meetings", "edit"]);
  if (noAccess) return noAccess;
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== "object") return NextResponse.json({ error: "Bad request." }, { status: 400 });

  let users;
  try {
    users = await listLsUsers();
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't reach LeadSimple." }, { status: 502 });
  }
  const input = parseTodoInput(b, users.map((u) => u.id));
  if ("error" in input) return NextResponse.json({ error: input.error }, { status: 400 });

  const p = await prisma.property.findUnique({
    where: { id: input.propertyId },
    select: { name: true, street1: true, street2: true, city: true, state: true, zip: true },
  });
  if (!p) return NextResponse.json({ error: "Property not found." }, { status: 404 });

  const dup = await findWaitingDuplicate(input.propertyId, input.userId, input.what);
  if (dup) {
    const due = new Date(`${dup.dueDate}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    return NextResponse.json(
      { error: `Already waiting for LeadSimple (due ${due}). Change that one on the LS tasks tab instead.`, duplicateId: dup.id },
      { status: 409 }
    );
  }

  const meetingDate = typeof b.meetingDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.meetingDate) ? b.meetingDate : null;
  const task = await enqueueLsTask({
    propertyId: input.propertyId,
    propertyLabel: p.name || p.street1,
    propertyAddress: formatAddress(p),
    what: input.what,
    assigneeId: input.userId,
    assigneeName: users.find((u) => u.id === input.userId)?.name ?? "",
    dueDate: input.date,
    priority: input.priority,
    linkTo: input.linkTo,
    meetingDate,
    createdBy: await who(),
  });
  return NextResponse.json({ ok: true, task });
}

export async function PATCH(req: NextRequest) {
  const noAccess = await apiGuard(["meetings", "edit"]);
  if (noAccess) return noAccess;
  const b = await req.json().catch(() => null);
  const id = Number(b?.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  if (b.done === undefined) {
    // Edit a waiting task.
    let users;
    try {
      users = await listLsUsers();
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't reach LeadSimple." }, { status: 502 });
    }
    const input = parseTodoInput({ ...b, propertyId: "edit" }, users.map((u) => u.id));
    if ("error" in input) return NextResponse.json({ error: input.error }, { status: 400 });
    const task = await updateLsTask(id, {
      what: input.what,
      assigneeId: input.userId,
      assigneeName: users.find((u) => u.id === input.userId)?.name ?? "",
      dueDate: input.date,
      priority: input.priority,
      linkTo: input.linkTo,
    });
    if (!task) return NextResponse.json({ error: "It's already done or gone." }, { status: 409 });
    return NextResponse.json({ ok: true, task });
  }
  const task = await setLsTaskDone(id, b.done !== false, await who());
  if (!task) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return NextResponse.json({ ok: true, task });
}

export async function DELETE(req: NextRequest) {
  const noAccess = await apiGuard(["meetings", "edit"]);
  if (noAccess) return noAccess;
  const id = Number(req.nextUrl.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  await deleteLsTask(id);
  return NextResponse.json({ ok: true });
}
