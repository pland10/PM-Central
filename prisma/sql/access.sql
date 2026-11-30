-- Access control (Admin → Access): roles, who holds them, settings, audit log.
-- The app creates these on first use (src/lib/access/access-db.ts); this file is
-- the same DDL for reference or pre-applying with `prisma db execute`. Safe to re-run.

CREATE TABLE IF NOT EXISTS access_roles (
     id          TEXT PRIMARY KEY,
     name        TEXT NOT NULL,
     description TEXT NOT NULL DEFAULT '',
     grants      JSONB NOT NULL DEFAULT '{}'::jsonb,
     updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
     updated_by  TEXT
   );

CREATE TABLE IF NOT EXISTS access_user_roles (
     email      TEXT PRIMARY KEY,
     role_id    TEXT NOT NULL REFERENCES access_roles(id),
     updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     updated_by TEXT
   );

CREATE TABLE IF NOT EXISTS access_settings (
     key        TEXT PRIMARY KEY,
     value      TEXT NOT NULL,
     updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     updated_by TEXT
   );

CREATE TABLE IF NOT EXISTS access_audit (
     id     BIGSERIAL PRIMARY KEY,
     at     TIMESTAMPTZ NOT NULL DEFAULT now(),
     actor  TEXT,
     action TEXT NOT NULL,
     target TEXT NOT NULL DEFAULT '',
     detail JSONB
   );

CREATE INDEX IF NOT EXISTS access_audit_at ON access_audit (at DESC);
