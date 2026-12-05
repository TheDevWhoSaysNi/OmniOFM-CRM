CREATE TABLE IF NOT EXISTS crm_notifications (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES crm_workspaces(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES crm_users(id) ON DELETE CASCADE,
  kind         text NOT NULL,
  title        text NOT NULL,
  body         text NOT NULL DEFAULT '',
  link         text NOT NULL DEFAULT '',
  read_at      timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_notifications_user_idx ON crm_notifications(user_id, workspace_id, created_at DESC);
