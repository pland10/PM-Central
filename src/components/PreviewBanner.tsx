"use client";

import { useState } from "react";

// Shown across the top while an access manager previews someone (Admin →
// Access → People → Preview). Everything below is what that person sees.
export function PreviewBanner({ email, roleName }: { email: string; roleName: string | null }) {
  const [busy, setBusy] = useState(false);
  async function exit() {
    setBusy(true);
    await fetch("/api/admin/access/preview", { method: "DELETE" });
    window.location.assign("/admin/access");
  }
  return (
    <div className="sticky top-0 z-50 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-amber-400 px-4 py-2 text-sm font-medium text-amber-950">
      <span>
        Previewing as <strong>{email}</strong> — {roleName ? <>role: {roleName}</> : <>no role (sees nothing)</>}. This is
        what they see.
      </span>
      <button
        onClick={exit}
        disabled={busy}
        className="rounded-md bg-amber-950 px-3 py-1 text-xs font-semibold text-amber-50 hover:bg-amber-900 disabled:opacity-60"
      >
        {busy ? "Exiting…" : "Exit preview"}
      </button>
    </div>
  );
}
