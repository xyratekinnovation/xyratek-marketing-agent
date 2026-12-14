#!/bin/sh
# Prints the database version and installed extensions. Run with: pnpm infra:check
set -e
psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -c "select 'postgres ' || current_setting('server_version')"
psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -c "select 'extension ' || extname || ' ' || extversion from pg_extension where extname in ('vector','pgcrypto','citext') order by extname"
psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -c "select 'vector test ' || ('[1,2,3]'::vector <-> '[1,2,4]'::vector)::text"
