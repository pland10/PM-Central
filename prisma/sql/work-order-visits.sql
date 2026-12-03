-- Work order calendar (Maintenance → Calendar): one row per visit — a work
-- order, the people going (PM Central user emails) and the time slot.
-- App-owned; src/lib/wo-visits-db.ts also creates it on first use.
-- Idempotent and additive: safe to re-run.
CREATE TABLE IF NOT EXISTS work_order_visits (
  id         SERIAL PRIMARY KEY,
  wo_id      TEXT NOT NULL,
  wo_number  TEXT NOT NULL DEFAULT '',
  assignees  TEXT[] NOT NULL,
  start_at   TIMESTAMPTZ NOT NULL,
  end_at     TIMESTAMPTZ NOT NULL,
  note       TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS work_order_visits_start_idx ON work_order_visits (start_at);
CREATE INDEX IF NOT EXISTS work_order_visits_wo_idx ON work_order_visits (wo_id);
