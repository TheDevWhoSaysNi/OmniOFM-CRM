-- Fanvue's per-message read flag (did the fan read our message), and a log so each QC alert is posted only once.
ALTER TABLE crm_messages ADD COLUMN IF NOT EXISTS fan_read boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS crm_qc_alerts (
  kind       text NOT NULL,            -- 'ppv' or 'newsub'
  ref        text NOT NULL,            -- message id (ppv) or conversation id (newsub)
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, ref)
);
