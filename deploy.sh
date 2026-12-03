#!/usr/bin/env bash
# Deploy the current branch to the VPS over SSH.
# SSH details are never in this file — set them in deploy.env (gitignored,
# copy from deploy.env.example) or export them before running:
#   DEPLOY_HOST=... DEPLOY_USER=... DEPLOY_PATH=... ./deploy.sh
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"

if [ -f deploy.env ]; then
  set -a
  source deploy.env
  set +a
fi

: "${DEPLOY_HOST:?Set DEPLOY_HOST (env var or deploy.env)}"
: "${DEPLOY_USER:?Set DEPLOY_USER (env var or deploy.env)}"
: "${DEPLOY_PATH:?Set DEPLOY_PATH (env var or deploy.env)}"
DEPLOY_PORT="${DEPLOY_PORT:-22}"

SSH_OPTS=(-p "$DEPLOY_PORT")
if [ -n "${DEPLOY_SSH_KEY:-}" ]; then
  SSH_OPTS+=(-i "${DEPLOY_SSH_KEY/#\~/$HOME}")
fi

REMOTE="$DEPLOY_USER@$DEPLOY_HOST"

echo "==> Syncing code to $REMOTE:$DEPLOY_PATH"
rsync -az --delete \
  -e "ssh ${SSH_OPTS[*]}" \
  --exclude '.git' \
  --exclude 'node_modules' \
  --exclude '.next' \
  --exclude 'apps/web/node_modules' \
  --exclude 'apps/api/api' \
  --exclude '.run' \
  --exclude 'deploy.env' \
  ./ "$REMOTE:$DEPLOY_PATH"

echo "==> Building and restarting services on the VPS"
ssh "${SSH_OPTS[@]}" "$REMOTE" bash -s <<EOF
set -euo pipefail
cd "$DEPLOY_PATH"

echo '--> API: build'
cd apps/api
go build -o api .
cd ../..

echo '--> Web: install + build'
cd apps/web
npm ci
npm run build
cd ../..

echo '--> Restart services (expects systemd units: omniofm-crm-api, omniofm-crm-web)'
sudo systemctl restart omniofm-crm-api
sudo systemctl restart omniofm-crm-web
sudo systemctl status omniofm-crm-api --no-pager -l | head -5
sudo systemctl status omniofm-crm-web --no-pager -l | head -5
EOF

echo "==> Deploy done."
