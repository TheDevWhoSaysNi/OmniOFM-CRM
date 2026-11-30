-- Custom email/password login alongside Firebase (Google).
ALTER TABLE crm_users ADD COLUMN IF NOT EXISTS password_hash text;
ALTER TABLE crm_users ALTER COLUMN firebase_uid DROP NOT NULL;
-- One account per email; skipped if legacy duplicate emails exist.
DO $$ BEGIN
  CREATE UNIQUE INDEX IF NOT EXISTS crm_users_email_key ON crm_users (lower(email));
EXCEPTION WHEN unique_violation THEN
  RAISE NOTICE 'duplicate emails exist; unique index skipped';
END $$;
