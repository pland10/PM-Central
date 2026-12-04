import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/supabase-server";
import { apiGuard } from "@/lib/access/access";
import { storeNoteImage } from "@/lib/note-images";

// A picture for a rich-text work-order note (Maintenance → Notes). Returns
// { url } for the editor to insert. See src/lib/note-images.ts.
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const noAccess = await apiGuard(["maintenance", "edit"]);
  if (noAccess) return noAccess;
  if (!(await getCurrentUser())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return storeNoteImage(req, "notes");
}
