import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrismaClient, Prisma } from "@prisma/client";
import { chromium } from "playwright";
import { CITI_HD_SELECTORS as S, CITI_HD_START_URL, classifyCitiLogin, classifyInvoicePage } from "../src/lib/citi-hd-portal";
import { parseHdInvoicesCsv } from "../src/lib/hd-invoices";
import { upsertHdInvoices } from "../src/lib/hd-invoices-db";

// Home Depot Pro card (Citi) → Accounting → Bank Transactions, daily.
//
// The card isn't on Plaid, so a headless browser signs in to Citi's commercial
// card site, opens View Invoices → Download List → CSV — the same "Invoices by
// Statement Date" file the Import Home Depot button takes — and saves it with
// the same upsert. Runs from sync-hd-invoices.yml (daily tier + the Data
// page's Refresh).
//
//   HD_PRO_EMAIL / HD_PRO_PASSWORD   the Citi login (GitHub secrets)
//
// Safety: ONE login attempt per run, never retried (repeated failures lock a
// bank account). The repo's Actions logs are public: counts only — never page
// text, invoice data or screenshots.

// The app's view name from the URL hash (e.g. "#sec/signon") — safe to log.
const screen = (url: string) => (/#[a-z]+\/[a-z]+/i.exec(url)?.[0] ?? "unknown screen");

// Structure only (ids, counts) for diagnosing a moved button — no page text.
// Checks every frame, since Citi may render the invoice list inside one.
async function pageShape(page: import("playwright").Page) {
  const frames = page.frames();
  const out: Record<string, unknown>[] = [];
  for (const [i, f] of frames.entries()) {
    try {
      const ids = await f
        .locator("[id]")
        .evaluateAll((els) => els.map((e) => e.id).filter((id) => /download|export|invoice|csv|list|btn/i.test(id)).slice(0, 40));
      out.push({
        frame: i,
        screen: (/#[a-z]+\/[a-z]+/i.exec(f.url())?.[0] ?? (f.url().startsWith("http") ? new URL(f.url()).pathname : "?")),
        buttons: await f.locator("button").count(),
        dialogs: await f.locator('[role="dialog"]').count(),
        ids,
      });
    } catch (e) {
      out.push({ frame: i, error: e instanceof Error ? e.message.split("\n")[0].slice(0, 160) : "unreadable" });
    }
  }
  return { frames: frames.length, detail: out };
}

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

// The invoices CSV, or null when Citi has no invoices on the current statement.
async function downloadInvoicesCsv(user: string, pass: string): Promise<string | null> {
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({
      userAgent: UA,
      viewport: { width: 1366, height: 900 },
      locale: "en-US",
      timezoneId: "America/New_York",
      acceptDownloads: true,
    });
    const page = await ctx.newPage();
    await page.goto(CITI_HD_START_URL, { timeout: 60_000, waitUntil: "domcontentloaded" });
    // The site is a single-page app that redirects to its sign-on view and
    // redraws the form; typing before it settles loses the input.
    await page.waitForTimeout(10_000);

    const id = page.locator(S.userId);
    const pw = page.locator(`${S.password}:visible`);
    if ((await id.count()) !== 1 || (await pw.count()) !== 1) {
      throw new Error(`Citi sign-in form not as expected at ${screen(page.url())} — not attempting to log in.`);
    }

    await id.click();
    await id.pressSequentially(user, { delay: 60 });
    await pw.click();
    await pw.pressSequentially(pass, { delay: 60 });
    await page.waitForTimeout(800);
    await pw.press("Enter");

    // Signed in = the account page's View Invoices button is showing (Sign
    // Off can sit hidden in the page while still on the sign-on view).
    await page.locator(S.viewInvoices).waitFor({ state: "visible", timeout: 45_000 }).catch(() => {});
    const outcome = classifyCitiLogin({
      signedIn: await page.locator(S.viewInvoices).isVisible().catch(() => false),
      passwordFieldVisible: (await page.locator(`${S.password}:visible`).count()) > 0,
      text: await page.locator("body").innerText().catch(() => ""),
    });
    if (outcome !== "ok") {
      const why: Record<string, string> = {
        otp: "Citi asked for a one-time code — sign in once by hand from a browser, then re-run.",
        bad_login: "Citi rejected the login — check the HD_PRO_EMAIL / HD_PRO_PASSWORD secrets (not retrying, to avoid a lockout).",
        blocked: "Citi blocked the automated browser.",
        unknown: "Citi sign-in didn't reach the account page.",
      };
      throw new Error(`Login ${outcome} at ${screen(page.url())}: ${why[outcome]}`);
    }
    console.log("Signed in to Citi.");

    await page.locator(S.viewInvoices).click();
    await page.waitForTimeout(5_000);
    // Either the Download List button, or Citi's "no invoices" placeholder when
    // the current statement has none yet (Download List is hidden then).
    await page
      .locator(`${S.downloadList}:visible, ${S.noInvoices}:visible`)
      .first()
      .waitFor({ timeout: 30_000 })
      .catch(() => {});
    const state = classifyInvoicePage({
      downloadListVisible: await page.locator(S.downloadList).isVisible().catch(() => false),
      noInvoicesVisible: await page.locator(S.noInvoices).isVisible().catch(() => false),
    });
    if (state === "empty") {
      console.log("No invoices on the current statement yet.");
      await page.locator(S.signOff).click({ timeout: 5_000 }).catch(() => {});
      return null;
    }
    if (state === "unknown") {
      // Citi moved something: log the page's SHAPE (screen name, element ids,
      // counts) so the selector can be fixed — never its text (public logs).
      console.log(`Download List not found on ${screen(page.url())}.`, JSON.stringify(await pageShape(page)));
      throw new Error("Couldn't find Download List or the no-invoices message on View Invoices.");
    }
    await page.locator(S.downloadList).click();
    await page.locator(S.csvRadio).waitFor({ state: "attached", timeout: 15_000 });
    await page.locator(S.csvRadio).check({ force: true });
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 30_000 }),
      page.locator(S.downloadButton).click(),
    ]);
    const path = join(tmpdir(), `hd-invoices-${Date.now()}.csv`);
    await download.saveAs(path);

    // Leave cleanly so the session doesn't linger.
    await page.locator(S.signOff).click({ timeout: 5_000 }).catch(() => {});
    return readFileSync(path, "utf8");
  } finally {
    await browser.close();
  }
}

async function main() {
  const user = process.env.HD_PRO_EMAIL ?? "";
  const pass = process.env.HD_PRO_PASSWORD ?? "";
  if (!user || !pass) throw new Error("HD_PRO_EMAIL / HD_PRO_PASSWORD are not set.");

  const csv = await downloadInvoicesCsv(user, pass);
  const { rows, errors } = csv === null ? { rows: [], errors: [] } : parseHdInvoicesCsv(csv);
  console.log(`Downloaded ${rows.length} invoice(s)${errors.length ? `, ${errors.length} unreadable line(s)` : ""}.`);

  const prisma = new PrismaClient();
  try {
    const { imported, updated } = await upsertHdInvoices(prisma, rows);
    console.log(`Saved: ${imported} new, ${updated} already imported.`);
    try {
      await prisma.$executeRaw(Prisma.sql`
        INSERT INTO sync_status (job, last_run_at, detail)
        VALUES ('hd_invoices', now(), ${`${rows.length} invoices (${imported} new)`})
        ON CONFLICT (job) DO UPDATE
          SET last_run_at = EXCLUDED.last_run_at, detail = EXCLUDED.detail`);
    } catch (e) {
      console.log(`  [warn] could not write sync_status heartbeat: ${e instanceof Error ? e.message : e}`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  // Error messages above are written to be safe for public logs.
  console.error("\nHome Depot invoice sync failed:", e instanceof Error ? e.message.split("\n")[0].slice(0, 200) : e);
  process.exit(1);
});
