#!/usr/bin/env bash
# Test only: run the whole mirror (FTCScout build, sync, REST server, crawl) in Docker against the
# mock FTC Events API. Usage: run-local.sh <work dir containing AutoScout/ and fixtures/>
# Containers and network are named astest-* and removed at the end.
set -euo pipefail
work="$(cd "${1:?work dir}" && pwd)"
net=astest-net
docker network create $net >/dev/null 2>&1 || true
docker rm -f astest-pg astest-node >/dev/null 2>&1 || true
docker run -d --name astest-pg --network $net \
  -e POSTGRES_USER=ftcscoutuser -e POSTGRES_PASSWORD=ftcscoutpassword -e POSTGRES_DB=ftcscoutdb \
  postgres:15 >/dev/null
trap 'docker rm -f astest-pg astest-node >/dev/null 2>&1; docker network rm '$net' >/dev/null 2>&1' EXIT

docker run --rm --name astest-node --network $net -v "$work":/work -w /work node:24 bash -c '
set -euo pipefail
apt-get update -qq >/dev/null && apt-get install -y -qq postgresql-client >/dev/null
bash AutoScout/mirror/setup-ftcscout.sh /work/ftcscout > /work/setup.log 2>&1 || { tail -40 /work/setup.log; exit 1; }
echo "setup ok"
node AutoScout/mirror/test/mock-ftc-api.mjs /work/fixtures 8099 > /work/mock.log 2>&1 &
mock=$!
until pg_isready -h astest-pg -q; do sleep 1; done
cd ftcscout/packages/server
export DATABASE_URL=postgres://ftcscoutuser:ftcscoutpassword@astest-pg:5432/ftcscoutdb PGPASSWORD=ftcscoutpassword
export FTC_API_KEY=dummy FTC_API_BASE=http://127.0.0.1:8099/v2.0 NODE_ENV=production SYNC_DB=1 SYNC_API=0 PORT=4000 FRONTEND_CODE=x LOGGING=0 CACHE_REQ=0
time node dist/mirror-sync.js > /work/sync.log 2>&1 || { tail -40 /work/sync.log; exit 1; }
grep "\[mirror\]" /work/sync.log
node dist/index.js > /work/server.log 2>&1 &
srv=$!
for i in $(seq 60); do curl -s -o /dev/null http://127.0.0.1:4000/rest/v1/teams/1 && break; sleep 1; done
rm -rf /work/out
node /work/AutoScout/mirror/crawl.mjs http://127.0.0.1:4000/rest/v1 /work/out 2026
pg_dump -h astest-pg -U ftcscoutuser -Fc ftcscoutdb > /work/db.dump 2>/dev/null || true
ls -la /work/db.dump
kill $srv $mock
'
