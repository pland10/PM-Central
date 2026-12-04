import { NextRequest, NextResponse } from "next/server";
import { isFeatureEnabled } from "@/config/features";
import { apiGuard, getAccess } from "@/lib/access/access";
import { storeNoteImage } from "@/lib/note-images";

// A picture for a rich-text Accounting note (Bank Transactions / Owner Draws →
// Notes). Accounting users only, like the notes themselves; stored apart from
// Maintenance's under accounting-notes/. See src/lib/note-images.ts.
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const noAccess = await apiGuard(["accounting", "edit"]);
  if (noAccess) return noAccess;
  if (!isFeatureEnabled("accounting") || !(await getAccess()).can("accounting")) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }
  return storeNoteImage(req, "accounting-notes");
}
