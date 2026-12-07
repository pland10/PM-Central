-- Reply by email to note emails (src/lib/note-reply*.ts). App-owned; the app
-- also creates these on first use. Additive + idempotent.
CREATE TABLE IF NOT EXISTS note_reply_threads (
  token        TEXT PRIMARY KEY,           -- the code in reply+<token>@<NOTE_REPLY_DOMAIN>
  kind         TEXT NOT NULL,              -- wo | txn | draw
  thread       JSONB NOT NULL,             -- which notes thread a reply is added to
  context      JSONB NOT NULL,             -- what the follow-up email shows
  participants TEXT[] NOT NULL DEFAULT '{}',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS note_reply_inbox (
  email_id    TEXT PRIMARY KEY,            -- Resend received-email id (each handled once)
  token       TEXT,
  from_email  TEXT,
  outcome     TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
