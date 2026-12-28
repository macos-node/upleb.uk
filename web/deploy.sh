#!/bin/bash
# deploy.sh — build the project map and push dist/ to the server.
# Usage: ./deploy.sh
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
SERVER="upleb.uk"   # a Host alias in ~/.ssh/config: the user, port and key live there
REMOTE_PATH="/var/www/upleb.uk/html"

# Deploy only a clean main that matches origin/main, so no machine can roll the
# site back from a stale checkout and every machine can see what is live.
echo "▸ checking the checkout…"
if [ -n "$(git status --porcelain)" ]; then
  echo "❌ uncommitted changes: commit or stash first"; exit 1
fi
branch=$(git rev-parse --abbrev-ref HEAD)
[ "$branch" = main ] || { echo "❌ on '$branch', not main"; exit 1; }
git fetch -q origin
here=$(git rev-parse HEAD); there=$(git rev-parse origin/main)
if [ "$here" != "$there" ]; then
  echo "❌ HEAD ${here:0:7} is not origin/main ${there:0:7}: pull (or push) first"; exit 1
fi

echo "▸ building ${here:0:7}…"
if [ ! -d node_modules ]; then npm ci --silent; fi
rm -rf dist
npm test
npm run build
[ -f dist/index.html ] || { echo "❌ dist/index.html missing"; exit 1; }

# A full disk fails after --delete has already removed the old files.
free=$(ssh "$SERVER" "df -Pk /var/www | awk 'NR==2 {print \$4}'")
[ "$free" -gt 102400 ] || { echo "❌ only ${free}K free on the server"; exit 1; }

# --chmod needs real rsync (Homebrew's on macOS), not the openrsync it ships.
echo "▸ rsync → $SERVER:$REMOTE_PATH"
rsync -rlptvz --delete --chmod=D755,F644 --exclude='.DS_Store' dist/ "$SERVER:$REMOTE_PATH/"

# The exit code is not proof: check what the server actually serves.
want=$(grep -o 'assets/index-[^"]*\.js' dist/index.html | head -1)
code=$(curl -sS -m 15 -o /dev/null -w '%{http_code}' "https://upleb.uk/$want" || true)
if curl -sS -m 15 "https://upleb.uk/" | grep -q "$want" && [ "$code" = 200 ]; then
  echo "✓ live at https://upleb.uk (${here:0:7}, $want)"
elif ssh "$SERVER" "grep -q '$want' $REMOTE_PATH/index.html && test -s $REMOTE_PATH/$want"; then
  echo "✓ uploaded (${here:0:7}, $want), but https://upleb.uk is not serving it."
  echo "  The vhost needs the front-page locations in nginx-upleb.uk.conf."
  exit 3
else
  echo "❌ the upload did not arrive ($want)"; exit 1
fi
