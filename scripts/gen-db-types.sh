#!/bin/sh
# Regenerates src/lib/supabase/database.types.ts from the production schema (read only), with the postgres-meta
# image already on the VPS. No port is opened and the password never leaves the server.
set -eu
ssh credmais-vps 'P=$(docker exec crediario_supabase-db-1 printenv POSTGRES_PASSWORD); docker run --rm --network crediario_supabase_default -e PG_META_GENERATE_TYPES=typescript -e PG_META_GENERATE_TYPES_INCLUDED_SCHEMAS=public -e PG_META_DB_URL="postgresql://postgres:$P@crediario_supabase-db-1:5432/postgres" supabase/postgres-meta:v0.96.3 2>/dev/null' > src/lib/supabase/database.types.ts.new
grep -q "export type Database" src/lib/supabase/database.types.ts.new && mv src/lib/supabase/database.types.ts.new src/lib/supabase/database.types.ts
