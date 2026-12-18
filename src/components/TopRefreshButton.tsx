"use client";

// Refresh in the top bar, where the eye goes first. The sidebar keeps its own
// (SidebarFooter) — installed Chrome apps tuck reload away under the ⋯ menu.
export function TopRefreshButton() {
  return (
    <button
      type="button"
      onClick={() => window.location.reload()}
      title="Refresh"
      aria-label="Refresh page"
      className="flex h-8 w-8 items-center justify-center rounded-md text-white/70 transition-colors hover:bg-white/10 hover:text-white"
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M21 12a9 9 0 1 1-2.64-6.36L21 8" />
        <path d="M21 3v5h-5" />
      </svg>
    </button>
  );
}
