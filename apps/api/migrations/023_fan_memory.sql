-- AI fan memory: facts and a 1-line summary per fan, filled by the background memory loop.
-- The cursor (cursor_at, cursor_id) is the last message the AI read, so no message is read twice.
CREATE TABLE IF NOT EXISTS crm_fan_memory (
  conversation_id uuid PRIMARY KEY REFERENCES crm_conversations(id) ON DELETE CASCADE,
  summary     text NOT NULL DEFAULT '',
  facts       jsonb NOT NULL DEFAULT '{}'::jsonb,
  locked      text[] NOT NULL DEFAULT '{}',   -- fact keys set by a chatter; the AI never changes them
  cursor_at   timestamptz,
  cursor_id   uuid,
  read_count  int NOT NULL DEFAULT 0,
  status      text NOT NULL DEFAULT 'building', -- building | ready | failed
  error       text NOT NULL DEFAULT '',
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Online / offline history, written by a trigger whenever the Fanvue sync changes fan_online.
CREATE TABLE IF NOT EXISTS crm_fan_sessions (
  id              bigserial PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES crm_conversations(id) ON DELETE CASCADE,
  online_at       timestamptz NOT NULL DEFAULT now(),
  offline_at      timestamptz
);
CREATE INDEX IF NOT EXISTS crm_fan_sessions_conv ON crm_fan_sessions(conversation_id, online_at DESC);

CREATE OR REPLACE FUNCTION crm_log_fan_presence() RETURNS trigger AS $$
BEGIN
  IF NEW.fan_online AND NOT coalesce(OLD.fan_online, false) THEN
    INSERT INTO crm_fan_sessions(conversation_id) VALUES (NEW.id);
  ELSIF NOT NEW.fan_online AND coalesce(OLD.fan_online, false) THEN
    UPDATE crm_fan_sessions SET offline_at = now() WHERE conversation_id = NEW.id AND offline_at IS NULL;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS crm_fan_presence ON crm_conversations;
CREATE TRIGGER crm_fan_presence AFTER UPDATE OF fan_online ON crm_conversations
  FOR EACH ROW WHEN (OLD.fan_online IS DISTINCT FROM NEW.fan_online) EXECUTE FUNCTION crm_log_fan_presence();
