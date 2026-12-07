import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { apiGuard } from "@/lib/access/access";
import { getCurrentUser } from "@/lib/auth/supabase-server";
import { formatAddress } from "@/lib/format";
import { parseTodoInput, todoComments, todoName } from "@/lib/ls-todo";
import { createTodoTask, listLsUsers } from "@/lib/ls-todo-api";

// Monday meeting → "+ LS task" (see src/lib/ls-todo.ts).
//   GET  → the LeadSimple people a task can be assigned to (meetings view)
//   POST { propertyId, userId, date, priority, what, meetingDate? } → create a
//        LeadSimple "ToDo Task" for that property (meetings edit)
export const dynamic = "force-dynamic";

export async function GET() {
  const noAccess = await apiGuard(["meetings", "view"]);
  if (noAccess) return noAccess;
  try {
    return NextResponse.json({ users: await listLsUsers() });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't reach LeadSimple." }, { status: 502 });
  }
}

export async function POST(req: NextRequest) {
  const noAccess = await apiGuard(["meetings", "edit"]);
  if (noAccess) return noAccess;
  const user = await getCurrentUser();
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

  const label = p.name || p.street1;
  const meetingDate = typeof b.meetingDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.meetingDate) ? b.meetingDate : input.date;
  const r = await createTodoTask({
    name: todoName(input.priority, label, input.what),
    comments: todoComments({ meetingDate, address: formatAddress(p), what: input.what, by: user?.name || user?.email || "PM Central" }),
    userId: input.userId,
    date: input.date,
  });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 502 });
  return NextResponse.json({ ok: true, link: r.link });
}
