import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/supabase-server";
import { listStaff } from "@/lib/staff";
import { sendEmail } from "@/lib/email";
import { matchStaffEmail, noteEmail, normalizeNoteBody, resolveRecipients, knownStaffEmails } from "@/lib/work-order-notes";
import { addNote, deleteNote, listNotes, markEmailed, noteAuthor, updateNote } from "@/lib/work-order-notes-db";
import { resolveWorkOrder } from "@/lib/work-order-note-target";
import { getTech } from "@/lib/work-order-tech-db";
import { notifyWorkOrderNote } from "@/lib/notify-wo-updated";
import { apiGuard, getAccess } from "@/lib/access/access";
import { readNoteBody } from "@/lib/rich-text";
import { noteReplyTo } from "@/lib/note-reply-send";

const readBody = (b: { body?: unknown; bodyHtml?: unknown } | null) => readNoteBody(b, normalizeNoteBody);

// Work-order notes (Work Orders list → Notes). Any signed-in user.
//   GET    ?wo=<id>                     → notes (newest first) + who can be emailed
//   POST   { woId, body, emailTo? }     → save; email only if emailTo is given
//                                          (one address or a list), and only to
//                                          PM-Central users — one email to all.
//   PATCH  { id, body }                 → edit a note (author or an admin)
//   (POST/PATCH may send `bodyHtml` instead of `body` for a rich-text note.)
//   DELETE ?id=<id>                     → delete a note (author or an admin)
export const dynamic = "force-dynamic";

// A note can be edited or deleted by whoever wrote it, or by an admin.
type SessionUser = { email?: string | null; role?: string | null };
const canModify = async (user: SessionUser, authorEmail: string) =>
  (await getAccess()).can("actions.delete", "edit") ||
  (!!user.email && !!authorEmail && user.email.toLowerCase() === authorEmail.toLowerCase());

export async function GET(req: NextRequest) {
  const noAccess = await apiGuard(["maintenance", "view"]);
  if (noAccess) return noAccess;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const woId = req.nextUrl.searchParams.get("wo") ?? "";
  if (!woId) return NextResponse.json({ error: "Missing wo." }, { status: 400 });
  try {
    const found = await resolveWorkOrder(woId);
    const [notes, staff] = await Promise.all([listNotes(found?.id ?? woId), listStaff()]);
    const wo = found?.wo ?? null;
    return NextResponse.json({
      notes,
      staff,
      assigneeEmail: matchStaffEmail(wo?.assignee_name ?? "", staff),
      me: user.email ?? "",
      canModerate: (await getAccess()).can("actions.delete", "edit"),
    });
  } catch (e) {
    console.error("[wo-notes] list failed:", e);
    return NextResponse.json({ error: "Could not load notes." }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const noAccess = await apiGuard(["maintenance", "edit"]);
  if (noAccess) return noAccess;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const b = await req.json().catch(() => null);
  const id = Number(b?.id);
  const { body, html } = readBody(b);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Missing note." }, { status: 400 });
  if (!body) return NextResponse.json({ error: "Write a note first." }, { status: 400 });

  try {
    const author = await noteAuthor(id);
    if (author === null) return NextResponse.json({ error: "Note not found." }, { status: 404 });
    if (!(await canModify(user, author))) {
      return NextResponse.json({ error: "You can only edit your own notes." }, { status: 403 });
    }
    const note = await updateNote(id, body, html);
    if (!note) return NextResponse.json({ error: "Note not found." }, { status: 404 });
    return NextResponse.json({ note });
  } catch (e) {
    console.error("[wo-notes] edit failed:", e);
    return NextResponse.json({ error: "Could not save the edit." }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const noAccess = await apiGuard(["maintenance", "edit"]);
  if (noAccess) return noAccess;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const id = Number(req.nextUrl.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Missing note." }, { status: 400 });

  try {
    const author = await noteAuthor(id);
    if (author === null) return NextResponse.json({ ok: true }); // already gone — idempotent
    if (!(await canModify(user, author))) {
      return NextResponse.json({ error: "You can only delete your own notes." }, { status: 403 });
    }
    await deleteNote(id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[wo-notes] delete failed:", e);
    return NextResponse.json({ error: "Could not delete the note." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const noAccess = await apiGuard(["maintenance", "edit"]);
  if (noAccess) return noAccess;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const b = await req.json().catch(() => null);
  const woId = typeof b?.woId === "string" ? b.woId : "";
  const { body, html } = readBody(b);
  if (!woId || !body) return NextResponse.json({ error: "Write a note first." }, { status: 400 });

  // Only PM-Central users can be emailed — never an arbitrary address. Recipients
  // are whoever's ticked in "Email to" plus anyone @mentioned in the note (those
  // email on save even without the picker).
  const wantsEmail = b?.emailTo !== undefined && b?.emailTo !== null;
  const hasMentions = Array.isArray(b?.mentions) && b.mentions.length > 0;
  const staff = wantsEmail || hasMentions ? await listStaff() : [];
  const picked = resolveRecipients(b?.emailTo, staff);
  if ("error" in picked) {
    return NextResponse.json({ error: "Pick people who use PM-Central to email." }, { status: 400 });
  }
  const recipients = [...new Set([...picked.emails, ...knownStaffEmails(b?.mentions, staff)])];

  try {
    const found = await resolveWorkOrder(woId);
    if (!found) return NextResponse.json({ error: "Work order not found." }, { status: 404 });
    const { wo } = found;
    const number = wo.wo_number ?? "—";
    const author = user.name || user.email || "PM-Central";
    const note = await addNote({ woId: found.id, woNumber: number, body, bodyHtml: html, authorEmail: user.email ?? "", authorName: author });

    // Ping the in-house tech on this WO (if any) that there's a new note — unless
    // they wrote it. Best-effort; never blocks saving the note.
    const tech = await getTech(found.id);
    if (tech) await notifyWorkOrderNote({ tech, woId: found.id, woNumber: number, byEmail: user.email ?? null, body });

    if (recipients.length === 0) return NextResponse.json({ note, emailed: false }, { status: 201 });

    const context = {
      number,
      issue: wo.title || wo.name || "Work order",
      property: wo.property_address ?? "",
      appUrl: `${req.nextUrl.origin}/maintenance`,
      leadSimpleUrl: wo.link ?? undefined,
    };
    // Replies go into this thread when reply-by-email is set up (src/lib/note-reply-send.ts).
    const replyTo = await noteReplyTo({
      kind: "wo",
      thread: { woId: found.id, woNumber: number },
      context,
      participants: [user.email ?? "", ...recipients],
    });
    const mail = noteEmail({ ...context, author, body, bodyHtml: html, replyToApp: !!replyTo });
    const sent = await sendEmail({ to: recipients, ...mail, replyTo: replyTo ?? user.email ?? undefined });
    if (!sent.ok) {
      return NextResponse.json({ note, emailed: false, emailError: sent.error }, { status: 201 });
    }
    const emailedTo = recipients.join(", ");
    await markEmailed(note.id, emailedTo);
    return NextResponse.json({ note: { ...note, emailedTo }, emailed: true }, { status: 201 });
  } catch (e) {
    console.error("[wo-notes] save failed:", e);
    return NextResponse.json({ error: "Could not save the note." }, { status: 500 });
  }
}
