"use client";

// "Take photo": opens the phone's camera straight away (capture), one picture
// per tap — no "Photo Library / Take Photo / Choose File" menu. Shown only on
// touch screens; on a computer the regular upload button is the way in.
export function TakePhotoButton({
  onFiles,
  className = "rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50",
  label = "📷 Take photo",
  disabled = false,
}: {
  onFiles: (files: File[]) => void;
  className?: string;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <label
      className={`hidden cursor-pointer items-center gap-1 [@media(pointer:coarse)]:inline-flex ${className} ${disabled ? "pointer-events-none opacity-50" : ""}`}
    >
      {label}
      <input
        type="file"
        accept="image/*"
        capture="environment"
        aria-label="Take photo"
        className="hidden"
        disabled={disabled}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) onFiles(files);
        }}
      />
    </label>
  );
}
