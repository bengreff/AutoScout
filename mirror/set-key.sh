#!/usr/bin/env bash
# Store the FTC Events API key as the repository secret FTC_API_KEY (run it in your own terminal).
# FIRST emails a username and an authorization key; the API wants base64("username:key").
# Nothing is printed or saved to disk; the key goes straight to GitHub.
set -euo pipefail
repo="${1:-bengreff/AutoScout}"
read -r -p "FTC Events API username: " user
read -r -s -p "FTC Events API authorization key (hidden): " key
echo
token="$(printf '%s:%s' "$user" "$key" | base64 | tr -d '\n')"
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 30 -H "Authorization: Basic $token" \
  "https://ftc-api.firstinspires.org/v2.0/2026/teams?teamNumber=12928")
if [ "$code" != "200" ]; then
  echo "FTC Events rejected that username/key (HTTP $code). Nothing was saved." >&2
  exit 1
fi
printf '%s' "$token" | gh secret set FTC_API_KEY --repo "$repo"
echo "Key works (HTTP 200) and is saved as FTC_API_KEY in $repo."
echo "Start the first sync: gh workflow run mirror.yml --repo $repo -f mode=full"
