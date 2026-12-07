-- Monday meeting "+ LS task" waiting list (src/lib/ls-task-queue-db.ts).
-- LeadSimple's API can't create manual tasks, so tasks wait here until they're
-- created in LeadSimple from the browser and marked done. App-owned; also
-- created on first use. Idempotent and additive: safe to re-run.
CREATE TABLE IF NOT EXISTS ls_task_queue (
  id               SERIAL PRIMARY KEY,
  property_id      TEXT NOT NULL,
  property_label   TEXT NOT NULL,
  property_address TEXT NOT NULL DEFAULT '',
  what             TEXT NOT NULL,
  assignee_id      TEXT NOT NULL,
  assignee_name    TEXT NOT NULL,
  due_date         DATE NOT NULL,
  priority         TEXT NOT NULL,
  meeting_date     DATE,
  created_by       TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  done_at          TIMESTAMPTZ,
  done_by          TEXT
);
CREATE INDEX IF NOT EXISTS ls_task_queue_open_idx ON ls_task_queue (done_at, created_at);
-- Dec 2026: which LeadSimple deal the task goes on (owner | tenant | none).
ALTER TABLE ls_task_queue ADD COLUMN IF NOT EXISTS link_to TEXT NOT NULL DEFAULT 'owner';
