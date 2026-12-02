-- Save order for messages. The AI memory bookmarks by this number (not the Fanvue send time), so a message
-- that is synced late, with an older send time, is still read on the next update and never skipped.
ALTER TABLE crm_messages ADD COLUMN IF NOT EXISTS seq bigserial;
CREATE INDEX IF NOT EXISTS crm_messages_conv_seq ON crm_messages(conversation_id, seq);
ALTER TABLE crm_fan_memory ADD COLUMN IF NOT EXISTS cursor_seq bigint;
-- Existing memories: carry the bookmark over to the last message they had read.
UPDATE crm_fan_memory fm SET cursor_seq = (SELECT max(m.seq) FROM crm_messages m
  WHERE m.conversation_id = fm.conversation_id AND (m.created_at, m.id) <= (fm.cursor_at, fm.cursor_id))
  WHERE fm.cursor_seq IS NULL AND fm.cursor_at IS NOT NULL;
