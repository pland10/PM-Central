# PM-Central — backlog

Ideas captured for later. Not scheduled yet; details to be nailed down when we
pick one up.

## One-time auto-archive of old bank transactions (through 2026-09-28)
On the Accounting → Bank Transactions tab, archive everything from the beginning
through **Sept 28, 2026** in one pass, to clear out the historical backlog.

- Likely a one-time admin action (button or script) over
  `plaid_transactions` with `posted_date <= 2026-09-28`.
- Open question to settle before building: does it archive **only** rows already
  recorded in both QuickBooks and Rentvine (same guard as the per-row and
  "Archive all recorded" actions), or **everything** through that date
  regardless of recorded status? The current archive paths all require
  both-recorded; a blanket date archive would need its own code path.
- Reversible either way — archived rows stay reviewable under the Archived
  filter and can be unarchived.

## Inspection summary emails
When an inspection is completed, send a summary to **info@pmilighthouse.com**.

- Trigger: an inspection moving to a "done/completed" state.
- Delivery: email to info@pmilighthouse.com (channel/format TBD).
- Open questions to settle before building: what goes in the summary (which
  fields, photos, pass/fail items, notes), whether it's one email per
  inspection or a digest, and which inspection source fires it (manual vs.
  synced).

## Property type names in the live sync
On the Properties page, most property types show correctly as "single family"
but some appear as raw numbers. The live sync (`liveRentvineSource` in
`src/import/sources/rentvine/client.ts`) only hard-codes propertyTypeID 1 =
"Single Family Home" and tries to fetch the full type list from
`/property-types` / `/propertyTypes` — both of which appear unavailable on this
account, so other type IDs fall through as the raw number.

Fix: find the correct Rentvine endpoint for the property-type list, or fill in
the `PROPERTY_TYPE_NAMES` map (ID → name) with the account's actual type IDs.
The transform's `RV_TYPE` table then maps the names to our slugs.

## Property-group tags + work orders in the live sync
The live Rentvine core sync (`scripts/sync-rentvine.ts`) currently refreshes
properties/units/owners/leases/tenants and deliberately leaves work orders and
property-group tags alone (it preserves whatever is already there). Follow-up:
sync those too.

- Property groups → tags: group **Squatterwatch Properties** = group ID 4
  (from `list_property_groups`). Need the REST endpoint for group membership so
  the sync can set `tags` (e.g. `squatterwatch`) per property.
- Work orders: `/workorders` and `/work-orders` both 404 on the Manager REST
  API — the correct endpoint still needs to be found before WO sync can be
  built. Until then the WO records loaded from the original snapshot are
  preserved by the sync.

## Preventive maintenance on the Maintenance page
Let the Maintenance page tell preventive work (e.g. HVAC tune-ups) apart from
reactive repairs, with a **Preventive / Reactive** filter and, likely,
preventive items left out of the attention list by default (decide when
picked up).

Findings (Oct 2026): no recurring work orders are set up in Rentvine; the 19
HVAC tune-ups were created by hand with free-text titles ("HVAC Tuneup",
"HVAC tune up", "HVAC tuneup"). Rentvine work orders already carry
`workOrderTypeID` and `recurringWorkOrderID` (unused so far).

Recommended source of truth — **Rentvine**, not LeadSimple or our DB:
1. Add a work order type "Preventive Maintenance" (Rentvine Settings →
   Maintenance → Work Order Types) and pick it on tune-ups.
2. Better: set seasonal jobs up as Rentvine **recurring work orders**; every WO
   they create has `recurringWorkOrderID`, so it's preventive with no data
   entry.
3. App side: `sync-rentvine-work-orders` stores the type + recurring link in
   `rv_work_orders` (additive columns); `WorkOrderRow` gets `preventive`;
   Maintenance gets the filter. Title fallback (`/tune[- ]?up/i`, etc.) so
   existing tune-ups are tagged until the type is used consistently.

## Owner Draws follow-ups (Accounting → Owner Draws)
Shipped Nov 24, 2026 (v1.0.448). Waiting on the team to settle the process
before picking these up.

- **Paid ticks itself from Rentvine.** Use the "Owner Payments" report (route
  `owner-payments`) to mark a row paid when the owner payment posts, instead of
  the manual checkbox. **On hold until the user decides the draw process.**
- **Past months hide unapproved rows.** `buildDrawRows` only lists rows with a
  snapshot (approved/paid) when there's no live data, so notes and edits on a
  past month's unapproved rows don't show. List them too.
- **Rows vanish when a portfolio leaves Rentvine.** A saved row (notes/edits)
  whose portfolio drops out of the Portfolio Balances report mid-month isn't
  shown. Show it with a "not in Rentvine" marker.
- **Import history (last).** Bring in the last month or two from the Owner
  Draws spreadsheet, only if still useful. User: "that should be the last
  thing we work on."

## Attribute rent payments into Rentvine from the Accounting tab
On Accounting → Bank Transactions, when an **incoming deposit** is a rent
payment, let the user attribute it to a lease/tenant and record it in Rentvine
as a tenant payment — instead of re-keying it into Rentvine by hand. Mirrors the
existing property picker + "Billed in Rentvine?" pattern, but pushes a write
back to Rentvine.

**Biggest open question — can we even write a payment to Rentvine? (settle first)**
- The Rentvine **MCP connector exposes no** create-payment / create-receipt /
  apply-to-ledger tool (checked Dec 2026) — only reads for receipts and
  transactions.
- REST (rentvine-api skill): `/accounting/receipts` is **read-only** (GET,
  tenant receipts, used by leadsimple-search `settlement_sync.py`).
  `/accounting/payments`, `/accounting/contributions`,
  `/accounting/owner-contributions` → 404/500; `/accounting/receipts/{id}` →
  400. The app's **only** Rentvine write today is `POST
  /maintenance/work-orders`.
- So the write endpoint is **unverified and may not exist/be exposed**. Before
  any build: use the probe-and-log method (rentvine-api skill) to find a
  supported "record tenant payment / apply receipt" endpoint, **and/or ask
  Rentvine support** whether the Manager API allows it. If it doesn't, this
  feature is blocked at the API — stop here.

**Double-counting is the main hazard.**
- Most rent is collected **through Rentvine's own processing** (tenant portal
  ACH/card → settlements → owner distributions) and is **already in Rentvine**.
  Recording a bank deposit as a Rentvine payment on top of that double-counts.
- This feature is really only for rent that arrives **outside** Rentvine —
  paper checks, Zelle/external transfers landing in the bank — that isn't
  already recorded.
- Guard it like "Billed in Rentvine?": before offering to record, check the
  synced receipts/`payments` data for a matching receipt (lease + amount +
  ~date) and warn/disable if one already exists. After a successful write,
  tick the row and store the returned Rentvine transaction id.

**Prerequisite — is the rent-receiving account even connected?**
- Plaid rows today are card/bank **expense** transactions (Amex, Home Depot…).
  Incoming rent only shows up if the **operating/trust bank account** that
  receives rent is connected to Plaid and credits sync. Confirm that first.

**UI / app side (the straightforward part, once the write exists).**
- Add a "Record rent in Rentvine" action on a deposit row (alongside the
  property picker / reimbursable toggle).
- Picker needs **lease + tenant** granularity (property → unit → lease →
  tenant), not just property; amount/date default from the transaction; charge
  type = Rent. The app already syncs leases + tenants.
- **Never retry the write** (double-create risk), same rule as the work-order
  POST.
- Gate behind `accounting` **edit**; it writes sensitive financial data, so
  treat it as a `data.*` action in the access catalog.
- TDD: mock the Rentvine write; test the dedup guard and the "already recorded"
  path hard.
