import { NextRequest, NextResponse } from "next/server";
import { getInspectionsDb, INSPECTION_PHOTOS_BUCKET } from "@/lib/inspections/supabase";
import { shrinkPhoto } from "@/lib/photo-shrink";

// Store a picture for a rich-text note (src/components/RichNoteEditor.tsx).
// Saved in the inspection-photos bucket under <folder>/<random uuid>.<ext> — a
// public, unguessable link, so it shows in the app and in the note's email.
// Callers check access first. Only browser-safe raster images (no SVG).

const MAX_BYTES = 15 * 1024 * 1024;
const TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };
const CONVERTIBLE = new Set(["image/heic", "image/heif"]); // only if they shrink to JPEG

export async function storeNoteImage(req: NextRequest, folder: "notes" | "accounting-notes"): Promise<NextResponse> {
  const form = await req.formData().catch(() => null);
  const file = form?.get("image");
  if (!(file instanceof File)) return NextResponse.json({ error: "No picture provided." }, { status: 400 });
  const type = (file.type || "").toLowerCase();
  if (!TYPES[type] && !CONVERTIBLE.has(type)) {
    return NextResponse.json({ error: "Pictures only (JPG, PNG, GIF or WebP)." }, { status: 400 });
  }
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "That picture is too big (15 MB max)." }, { status: 413 });

  const db = getInspectionsDb();
  if (!db) return NextResponse.json({ error: "Picture storage isn't configured." }, { status: 503 });

  const photo = await shrinkPhoto(Buffer.from(await file.arrayBuffer()), type);
  const ext = TYPES[photo.contentType];
  if (!ext) return NextResponse.json({ error: "Couldn't read that picture — try a JPG or PNG." }, { status: 400 });

  const path = `${folder}/${crypto.randomUUID()}.${ext}`;
  const bucket = db.storage.from(INSPECTION_PHOTOS_BUCKET);
  const up = await bucket.upload(path, photo.buffer, { contentType: photo.contentType });
  if (up.error) {
    console.error("[note-image] upload failed:", up.error.message);
    return NextResponse.json({ error: "Couldn't upload the picture." }, { status: 502 });
  }
  return NextResponse.json({ url: bucket.getPublicUrl(path).data.publicUrl }, { status: 201 });
}
