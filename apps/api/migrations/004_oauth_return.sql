-- Where to send the user after Fanvue OAuth: 'connections' (default) or 'setup' (the /crm/new wizard).
ALTER TABLE crm_oauth_states ADD COLUMN IF NOT EXISTS return_to text NOT NULL DEFAULT 'connections';
