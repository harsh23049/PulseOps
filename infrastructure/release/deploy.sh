#!/bin/sh
# Run on an explicitly approved deployment host only.
set -eu
: "${TAG:?}" "${RELEASE_ENV:?}" "${APPROVED_SHA:?}"
test "$APPROVED_SHA" = "$TAG"
test "${#TAG}" = 40
case "$TAG" in *[!a-f0-9]*) exit 1;; esac
case "$RELEASE_ENV" in staging|production) ;; *) exit 1;; esac
dir=/etc/pulseops/$RELEASE_ENV
test "$(cat "$dir/backup-confirmed-sha")" = "$TAG"
dc() {
 docker compose -p "pulse-$RELEASE_ENV" --env-file "$dir/runtime.env" -f infrastructure/release/compose.yml -f infrastructure/release/public.yml "$@"
}
dc config -q
for image in server web ai migration postgres redis qdrant; do docker image inspect "pulse9-$image:$TAG" >/dev/null; done
dc up -d --no-build --wait postgres redis qdrant
dc stop web api worker
dc run --rm --no-deps migration
dc run --rm --no-deps migration ../node_modules/.bin/prisma migrate status
dc exec -T postgres psql -U postgres -d ops -v ON_ERROR_STOP=1 -c 'REVOKE ALL ON TABLE _prisma_migrations FROM runtime'
dc up --no-build -d --wait --wait-timeout 180 ai api worker web
dc exec -T api node dist/jobs/diagnostics.js
host=$(dc exec -T web printenv PUBLIC_HOST)
curl --max-time 15 --retry 5 --retry-all-errors -fsS "https://$host/api/v1/health/ready" >/dev/null
curl --max-time 15 -fsS "https://$host/dashboard" |grep -q 'id="root"'
