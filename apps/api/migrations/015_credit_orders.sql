-- Credit purchases through the payment gateway. One row per checkout; paid once, credits granted once.
CREATE TABLE IF NOT EXISTS crm_credit_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  pack_id text NOT NULL,
  credits bigint NOT NULL,
  amount_cents bigint NOT NULL,
  status text NOT NULL DEFAULT 'pending', -- pending | paid | failed
  checkout_url text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz
);
CREATE INDEX IF NOT EXISTS crm_credit_orders_ws ON crm_credit_orders (workspace_id, created_at DESC);
