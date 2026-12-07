-- Every inspection summary sent from the app (to the office inbox or to the
-- property's owners): src/lib/inspections/owner-email.ts. App-owned; the app
-- also creates it on first use. Idempotent / additive.
CREATE TABLE IF NOT EXISTS inspection_summary_sends (
  id            SERIAL PRIMARY KEY,
  inspection_id INTEGER NOT NULL,
  kind          TEXT NOT NULL,          -- 'office' | 'owner'
  sent_by       TEXT,                   -- sender's email
  recipients    TEXT[] NOT NULL DEFAULT '{}',
  sent_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS inspection_summary_sends_insp_idx ON inspection_summary_sends (inspection_id, sent_at DESC);
