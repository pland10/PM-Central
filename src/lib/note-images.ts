import { NextRequest, NextResponse } from "next/server";
import { getInspectionsDb, INSPECTION_PHOTOS_BUCKET } from "@/lib/inspections/supabase";
import { shrinkPhoto } from "@/lib/photo-shrink";

// Store a picture or a PDF for a rich-text note (src/components/RichNoteEditor.tsx).
// Pictures: inspection-photos bucket, <folder>/<random uuid>.<ext>, shown in the
// note. PDFs: <folder>/<random uuid>/<file name>.pdf, added as a link — only
// real PDFs (they must start with "%PDF-"). Public, unguessable links, so they
// work in the app and in the note's email. Callers check access first. Only
// browser-safe raster images (no SVG). Returns { url, kind: "image" | "file", name }.

const MAX_BYTES = 15 * 1024 * 1024;
const TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };
const CONVERTIBLE = new Set(["image/heic", "image/heif"]); // only if they shrink to JPEG

export async function storeNoteImage(req: NextRequest, folder: "notes" | "accounting-notes"): Promise<NextResponse> {
  const form = await req.formData().catch(() => null);
  const file = form?.get("image");
  if (!(file instanceof File)) return NextResponse.json({ error: "No picture provided." }, { status: 400 });
  const type = (file.type || "").toLowerCase();
  const isPdf = type === "application/pdf";
  if (!TYPES[type] && !CONVERTIBLE.has(type) && !isPdf) {
    return NextResponse.json({ error: "Pictures or PDFs only (JPG, PNG, GIF, WebP or PDF)." }, { status: 400 });
  }
  if (file.size > MAX_BYTES) return NextResponse.json({ error: `That ${isPdf ? "PDF" : "picture"} is too big (15 MB max).` }, { status: 413 });

  const db = getInspectionsDb();
  if (!db) return NextResponse.json({ error: "Picture storage isn't configured." }, { status: 503 });

  if (isPdf) {
    const buffer = Buffer.from(await file.arrayBuffer());
    if (!buffer.subarray(0, 1024).toString("latin1").includes("%PDF-")) {
      return NextResponse.json({ error: "That file isn't a readable PDF." }, { status: 400 });
    }
    const name = safeName(file.name || "document.pdf");
    const path = `${folder}/${crypto.randomUUID()}/${/\.pdf$/i.test(name) ? name : `${name}.pdf`}`;
    const bucket = db.storage.from(INSPECTION_PHOTOS_BUCKET);
    const up = await bucket.upload(path, buffer, { contentType: "application/pdf" });
    if (up.error) {
      console.error("[note-file] PDF upload failed:", up.error.message);
      return NextResponse.json({ error: "Couldn't upload the PDF." }, { status: 502 });
    }
    return NextResponse.json({ url: bucket.getPublicUrl(path).data.publicUrl, kind: "file", name: file.name || "document.pdf" }, { status: 201 });
  }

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
  return NextResponse.json({ url: bucket.getPublicUrl(path).data.publicUrl, kind: "image", name: file.name }, { status: 201 });
}

// Store a file that came with an emailed reply (src/lib/note-reply-attachments.ts).
// Pictures are shrunk and saved like the ones added in the editor; other files
// keep their name under a random folder (<folder>/<uuid>/<name>) so the link
// downloads with a sensible name. Anything that a browser might run (HTML,
// SVG, scripts…) is stored as a plain download. Returns the public link, or
// null when it couldn't be stored.
const FILE_TYPES = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/csv",
  "text/plain",
  "application/zip",
  "video/mp4",
  "video/quicktime",
]);
export const NOTE_FILE_MAX_BYTES = MAX_BYTES;
export const isNotePicture = (type: string) => !!TYPES[type.toLowerCase()] || CONVERTIBLE.has(type.toLowerCase());

export async function storeNoteFile(
  buffer: Buffer,
  contentType: string,
  filename: string,
  folder: "notes" | "accounting-notes",
): Promise<{ url: string; picture: boolean } | null> {
  const db = getInspectionsDb();
  if (!db) return null;
  const type = contentType.toLowerCase();
  let path: string;
  let body = buffer;
  let storedType: string;
  let picture = false;
  if (isNotePicture(type)) {
    const photo = await shrinkPhoto(buffer, type);
    const ext = TYPES[photo.contentType];
    if (ext) {
      path = `${folder}/${crypto.randomUUID()}.${ext}`;
      body = photo.buffer;
      storedType = photo.contentType;
      picture = true;
    } else {
      path = `${folder}/${crypto.randomUUID()}/${safeName(filename)}`; // e.g. a HEIC that didn't convert
      storedType = "application/octet-stream";
    }
  } else {
    path = `${folder}/${crypto.randomUUID()}/${safeName(filename)}`;
    storedType = FILE_TYPES.has(type) ? type : "application/octet-stream";
  }
  const bucket = db.storage.from(INSPECTION_PHOTOS_BUCKET);
  const up = await bucket.upload(path, body, { contentType: storedType });
  if (up.error) {
    console.error("[note-file] upload failed:", up.error.message);
    return null;
  }
  return { url: bucket.getPublicUrl(path).data.publicUrl, picture };
}

function safeName(name: string): string {
  const n = name
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/_+(?=\.)/g, "")
    .replace(/^[._]+/, "")
    .slice(-100);
  return n || "file";
}
