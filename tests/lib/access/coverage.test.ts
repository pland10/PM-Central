import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Every page and API route must check access (requireAccess / apiGuard), so a
// new page can't quietly skip it. The few that don't are listed with a reason.

const root = join(__dirname, "../../..");
function walk(dir: string, name: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, name, out);
    else if (f === name) out.push(relative(root, p));
  }
  return out;
}

const PAGE_EXEMPT: Record<string, string> = {
  "src/app/(app)/notifications/page.tsx": "your own notification settings",
  "src/app/(app)/contacts/page.tsx": "placeholder, no data",
  "src/app/(app)/accounting/transactions/page.tsx": "redirect only",
  "src/app/login/page.tsx": "the sign-in page",
};
const API_EXEMPT_PREFIX: Record<string, string> = {
  "src/app/api/cron/": "server jobs, CRON_SECRET",
  "src/app/api/webhooks/": "shared-secret webhooks",
  "src/app/api/health/": "public health check",
  "src/app/api/push/": "your own push subscription",
  "src/app/api/admin/access/": "own gate (admin.access + owner rules)",
};

describe("access coverage", () => {
  it("every page checks access", () => {
    const missing = walk(join(root, "src/app"), "page.tsx").filter(
      (f) => !PAGE_EXEMPT[f] && !/requireAccess\(/.test(readFileSync(join(root, f), "utf8"))
    );
    expect(missing).toEqual([]);
  });

  it("every API handler checks access", () => {
    const missing: string[] = [];
    for (const f of walk(join(root, "src/app/api"), "route.ts")) {
      if (Object.keys(API_EXEMPT_PREFIX).some((p) => f.startsWith(p))) continue;
      const src = readFileSync(join(root, f), "utf8");
      const handlers = (src.match(/export async function (GET|POST|PUT|PATCH|DELETE)\b/g) ?? []).length;
      const guards = (src.match(/apiGuard\(/g) ?? []).length;
      if (guards < handlers) missing.push(`${f} (${guards}/${handlers})`);
    }
    expect(missing).toEqual([]);
  });
});
