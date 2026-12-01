-- 2FA (TOTP) for users, and weekly shift schedule per workspace.
ALTER TABLE crm_users ADD COLUMN IF NOT EXISTS totp_secret bytea;            -- sealed secret (AES-GCM)
ALTER TABLE crm_users ADD COLUMN IF NOT EXISTS totp_enabled boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS crm_shift_slots (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES crm_workspaces(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES crm_users(id) ON DELETE CASCADE,
  creator_id   uuid REFERENCES crm_creators(id) ON DELETE CASCADE,   -- null = any creator
  weekday      int  NOT NULL CHECK (weekday BETWEEN 0 AND 6),        -- 0 = Sunday
  start_min    int  NOT NULL CHECK (start_min BETWEEN 0 AND 1439),   -- minutes after midnight, workspace timezone
  end_min      int  NOT NULL CHECK (end_min BETWEEN 1 AND 1440),
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (end_min > start_min)
);
CREATE INDEX IF NOT EXISTS crm_shift_slots_ws ON crm_shift_slots(workspace_id, weekday);
