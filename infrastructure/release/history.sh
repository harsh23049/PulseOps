#!/bin/sh
# Dedicated local rehearsal only. Use fresh databases and preserve the source.
set -eu
: "${LOCAL_ENV:?}"
pg() {
 docker compose -p p9restore --env-file "$LOCAL_ENV" -f infrastructure/release/compose.yml -f infrastructure/release/local.yml exec -T postgres "$@"
}
suffix=$(openssl rand -hex 5)
a=dr_fixture_$suffix
b=dr_restored_$suffix
dir=$(mktemp -d)
pg pg_dump -U postgres -Fc --no-owner --no-acl ops > "$dir/base"
pg createdb -U postgres "$a"
pg pg_restore -U postgres --exit-on-error --single-transaction -d "$a" < "$dir/base"
pg psql -U postgres -v ON_ERROR_STOP=1 -d "$a" < infrastructure/release/history.sql
pg pg_dump -U postgres -Fc --no-owner --no-acl "$a" > "$dir/with-history"
pg createdb -U postgres "$b"
pg pg_restore -U postgres --exit-on-error --single-transaction -d "$b" < "$dir/with-history"
query='select count(*) from "IncidentInvestigation" a join incidents i on i.id=a."incidentId" join projects p on p.id=a."projectId" and p.workspace_id=a."workspaceId" where a.model='\''recovery-fixture'\'' and i.status='\''RESOLVED'\'';'
test "$(pg psql -U postgres -d "$b" -Atc "$query")" = 1
echo 'Restored one synthetic disabled-provider history row linked to the resolved incident and workspace'
