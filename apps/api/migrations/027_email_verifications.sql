-- One-time links that prove a password sign-up owns its email (invites need a verified email).
CREATE TABLE IF NOT EXISTS crm_email_verifications (
  token_hash  bytea PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES crm_users(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_email_verifications_user_idx ON crm_email_verifications(user_id);
