-- "View as" sessions: an admin/owner opens a short session as a lower-ranked member.
ALTER TABLE crm_sessions ADD COLUMN IF NOT EXISTS impersonator_id uuid REFERENCES crm_users(id) ON DELETE CASCADE;
