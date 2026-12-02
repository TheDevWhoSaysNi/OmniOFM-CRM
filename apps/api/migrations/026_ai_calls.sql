-- Log of every AI call (reply ideas, fan memory): who, which model, tokens, cost, time, and the prompt/answer.
CREATE TABLE IF NOT EXISTS crm_ai_calls (
  id bigserial PRIMARY KEY,
  workspace_id uuid NOT NULL,
  kind text NOT NULL,
  creator_id uuid,
  conversation_id uuid,
  user_id uuid,
  model text NOT NULL DEFAULT '',
  tokens_in int NOT NULL DEFAULT 0,
  tokens_out int NOT NULL DEFAULT 0,
  cost_micro bigint NOT NULL DEFAULT 0,
  ms int NOT NULL DEFAULT 0,
  error text NOT NULL DEFAULT '',
  prompt_system text NOT NULL DEFAULT '',
  prompt_user text NOT NULL DEFAULT '',
  answer text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS crm_ai_calls_ws_idx ON crm_ai_calls (workspace_id, created_at DESC);
