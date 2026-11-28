-- Roles match the Chatbot (Ryan, 2026-11-28): owner, admin, management, member.
ALTER TABLE crm_workspace_members DROP CONSTRAINT IF EXISTS crm_workspace_members_role_check;
ALTER TABLE crm_workspace_invites DROP CONSTRAINT IF EXISTS crm_workspace_invites_role_check;
UPDATE crm_workspace_members SET role = CASE role WHEN 'manager' THEN 'management' WHEN 'chatter' THEN 'member' ELSE role END WHERE role IN ('manager','chatter');
UPDATE crm_workspace_invites SET role = CASE role WHEN 'manager' THEN 'management' WHEN 'chatter' THEN 'member' ELSE role END WHERE role IN ('manager','chatter');
ALTER TABLE crm_workspace_members ADD CONSTRAINT crm_workspace_members_role_check CHECK (role IN ('owner','admin','management','member'));
ALTER TABLE crm_workspace_invites ADD CONSTRAINT crm_workspace_invites_role_check CHECK (role IN ('admin','management','member'));
