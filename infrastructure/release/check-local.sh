#!/bin/sh
# A fresh Compose project only. Persists its volumes for troubleshooting.
set -eu
umask 077
dir=$(mktemp -d)
echo "Local rehearsal directory $dir"
sh infrastructure/release/local-env.sh "$dir/local.env"
project=p9check$(openssl rand -hex 4)
echo "$project" > "$dir/project"
export TAG=$project
dc() {
 docker compose -p "$project" --env-file "$dir/local.env" -f infrastructure/release/compose.yml -f infrastructure/release/local.yml "$@"
}
dc config -q
dc build migration api web ai
trap 'dc stop' EXIT
dc up --no-build -d --wait postgres qdrant redis objects
dc run --rm --no-deps migration
dc run --rm --no-deps migration ../node_modules/.bin/prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --exit-code
dc up --no-build -d --wait --wait-timeout 180 ai api worker web
dc exec -T api node < infrastructure/release/bucket.cjs
dc cp web:/data/caddy/pki/authorities/local/root.crt "$dir/ca.crt"
node infrastructure/release/browser.cjs
npm run build:sdk
npm pack -w pulseops-node --pack-destination "$dir"
cp infrastructure/release/smoke.cjs "$dir/"
(cd "$dir" && npm install --ignore-scripts express@4 ./pulseops-node-0.1.0.tgz && NODE_EXTRA_CA_CERTS="$dir/ca.crt" KEEP_FIXTURE=yes node smoke.cjs)
dc stop objects
dc exec -T -e ACTION=offline api node < infrastructure/release/recovery.cjs
dc start objects
dc restart redis
dc up -d --no-build --wait --wait-timeout 120
dc exec -T -e ACTION=reindex api node < infrastructure/release/recovery.cjs
dc exec -T -e ACTION=remove api node < infrastructure/release/recovery.cjs
dc exec -T api node dist/jobs/diagnostics.js
