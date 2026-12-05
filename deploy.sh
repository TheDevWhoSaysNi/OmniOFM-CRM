#!/usr/bin/env bash
# Deploy apps/ to the OmniOFM VPS (production CRM, crm.omniofm.com) over SSH.
# Connection details live in deploy.env (gitignored; copy deploy.env.example) or in the environment.
#
# What it does (see ssh_deploy_rules/SSH-ACCESS.md for hosts and key):
#   1. backs up the running API binary and web build under /var/backups on the server
#   2. rsyncs ONLY apps/ (never .env files, the server's crm-api binary, node_modules or .next)
#   3. builds the API into crm-api.new, builds the web app, swaps the binary, restarts the services
#   4. health-checks both. Migrations run automatically when the API starts.
# Use DRY_RUN=1 ./deploy.sh to see which files would change without touching the server.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

if [ -f deploy.env ]; then set -a; source deploy.env; set +a; fi
: "${DEPLOY_HOST:?Set DEPLOY_HOST (env var or deploy.env)}"
: "${DEPLOY_USER:?Set DEPLOY_USER (env var or deploy.env)}"
: "${DEPLOY_PATH:?Set DEPLOY_PATH, e.g. /var/www/omniofm-crm}"
DEPLOY_PORT="${DEPLOY_PORT:-22}"
APP_USER="${DEPLOY_APP_USER:-deploy}"   # the Linux user that owns the app files and runs the services
API_UNIT="${DEPLOY_API_UNIT:-omniofm-crm-api}"
WEB_UNIT="${DEPLOY_WEB_UNIT:-omniofm-crm}"

SSH_OPTS=(-p "$DEPLOY_PORT" -o IdentitiesOnly=yes -o BatchMode=yes)
[ -n "${DEPLOY_SSH_KEY:-}" ] && SSH_OPTS+=(-i "${DEPLOY_SSH_KEY/#\~/$HOME}")
REMOTE="$DEPLOY_USER@$DEPLOY_HOST"
ssh_r() { ssh "${SSH_OPTS[@]}" "$REMOTE" "$@"; }

EXCLUDES=(--exclude node_modules --exclude .next --exclude '.env*' --exclude '*.log' --exclude 'crm-api*'
  --exclude '/api/api' --exclude .vercel --exclude '*.tsbuildinfo' --exclude next-env.d.ts)
RSYNC=(rsync -rlcz --no-perms --no-owner --no-group --delete -i --rsync-path="sudo -u $APP_USER rsync" -e "ssh ${SSH_OPTS[*]}" "${EXCLUDES[@]}")

if [ "${DRY_RUN:-}" = "1" ]; then
  echo "==> Dry run: files that would change"
  "${RSYNC[@]}" -n apps/ "$REMOTE:$DEPLOY_PATH/apps/" | grep -v '^\.d\|^cd' || true
  exit 0
fi

STAMP=$(date +%Y%m%d%H%M)
echo "==> Backing up the running build to /var/backups/omniofm-crm-$STAMP"
ssh_r "sudo mkdir -p /var/backups/omniofm-crm-$STAMP && sudo cp -a $DEPLOY_PATH/apps/api/crm-api /var/backups/omniofm-crm-$STAMP/crm-api && sudo cp -a $DEPLOY_PATH/apps/web/.next /var/backups/omniofm-crm-$STAMP/web-next"

echo "==> Syncing apps/ to $REMOTE:$DEPLOY_PATH/apps/"
"${RSYNC[@]}" apps/ "$REMOTE:$DEPLOY_PATH/apps/"

echo "==> Building on the VPS"
ssh_r "cd $DEPLOY_PATH/apps/api && sudo -u $APP_USER bash -lc 'go build -o crm-api.new .'"
ssh_r "cd $DEPLOY_PATH/apps/web && sudo -u $APP_USER bash -lc 'npm ci && npm run build'"

echo "==> Swapping the API binary and restarting"
ssh_r "cd $DEPLOY_PATH/apps/api && sudo -u $APP_USER mv crm-api.new crm-api && sudo systemctl restart $API_UNIT && sleep 6 && sudo systemctl restart $WEB_UNIT && sleep 8"

echo "==> Health check"
ssh_r "systemctl is-active $API_UNIT $WEB_UNIT; curl -s -o /dev/null -w 'api %{http_code}\n' localhost:4001/health; curl -s -o /dev/null -w 'web %{http_code}\n' localhost:4100/login"
echo "==> Deploy done. To roll back: restore /var/backups/omniofm-crm-$STAMP/crm-api and web-next, then restart both services."
