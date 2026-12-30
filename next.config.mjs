/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Don't let the client Router Cache serve a stale page after a soft
  // navigation: with both at 0, navigating away from a screen and back always
  // refetches its server data instead of replaying an old snapshot. This is the
  // app-wide guard behind the per-mutation router.refresh() calls (e.g. the
  // Accounting → Rentvine batches screen), so saved changes never "disappear"
  // until a hard refresh.
  experimental: {
    staleTimes: { dynamic: 0, static: 0 },
  },
  // Emit a self-contained server bundle (.next/standalone) so the app can run
  // in a small container on any host — Vercel, Railway, Render, Fly, a VPS.
  // Harmless on hosts that build Next.js natively.
  output: "standalone",
  images: {
    // Inspection photos live in Supabase Storage; allow next/image to optimize
    // them (resized/compressed thumbnails for the grid, full image on click).
    // Uses sharp at runtime — bundled into the standalone output.
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
    ],
  },
};

export default nextConfig;
