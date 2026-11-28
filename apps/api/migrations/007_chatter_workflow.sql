-- Ryan's chatter workflow (2026-11-28): LAWN profile, last fan message time (Ghost / follow-up), shift hand-over notes.
ALTER TABLE crm_conversations ADD COLUMN IF NOT EXISTS lawn jsonb NOT NULL DEFAULT '{}';
ALTER TABLE crm_conversations ADD COLUMN IF NOT EXISTS last_fan_at timestamptz;
UPDATE crm_conversations v SET last_fan_at = (SELECT max(created_at) FROM crm_messages m WHERE m.conversation_id = v.id AND m.sender = 'fan')
  WHERE last_fan_at IS NULL;
CREATE INDEX IF NOT EXISTS crm_msg_conv_sender ON crm_messages(conversation_id, sender, created_at);

CREATE TABLE IF NOT EXISTS crm_shift_notes (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id  uuid NOT NULL REFERENCES crm_workspaces(id) ON DELETE CASCADE,
  user_id       uuid REFERENCES crm_users(id) ON DELETE SET NULL,
  text          text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_shift_notes_ws ON crm_shift_notes(workspace_id, created_at DESC);
