#!/usr/bin/env bash
# Fetch FTCScout's server at a pinned commit, add the mirror's sync driver, and build it.
# Usage: mirror/setup-ftcscout.sh <target dir>
# FTCScout (https://github.com/ftc-scout/ftc-scout) is GPL-3.0; it is used unchanged except for the
# one-line FTC_API_BASE override below (lets tests point it at saved API responses).
set -euo pipefail

FTCSCOUT_REPO="https://github.com/ftc-scout/ftc-scout.git"
FTCSCOUT_COMMIT="c0c303e640ef1b24c7a7af2de38232e85f13547f"   # main on 2026-11-10 (BIOBUZZ support)

here="$(cd "$(dirname "$0")" && pwd)"
dest="${1:?usage: setup-ftcscout.sh <target dir>}"

if [ ! -d "$dest/.git" ]; then
  git init -q "$dest"
  git -C "$dest" remote add origin "$FTCSCOUT_REPO"
fi
git -C "$dest" fetch -q --depth 1 origin "$FTCSCOUT_COMMIT"
git -C "$dest" checkout -q --force FETCH_HEAD

api="$dest/packages/server/src/ftc-api/get-from-ftc-api.ts"
sed -i.bak 's#`https://ftc-api.firstinspires.org/v2.0/${path}?${paramsString}`#`${process.env.FTC_API_BASE ?? "https://ftc-api.firstinspires.org/v2.0"}/${path}?${paramsString}`#' "$api"
rm -f "$api.bak"
grep -q 'process.env.FTC_API_BASE' "$api" || { echo "FTC_API_BASE patch did not apply to $api" >&2; exit 1; }

cp "$here/mirror-sync.ts" "$dest/packages/server/src/mirror-sync.ts"

cd "$dest"
# All workspaces with dev tools (TypeScript, husky), as FTCScout's Dockerfile does (`npm install --include=dev`);
# some of the server's type packages come in via web. --include=dev matters when NODE_ENV=production.
npm ci --no-audit --no-fund --include=dev
npm run common:build
npm run server:build
test -f packages/server/dist/mirror-sync.js
echo "FTCScout server built at $dest (commit $FTCSCOUT_COMMIT)"
