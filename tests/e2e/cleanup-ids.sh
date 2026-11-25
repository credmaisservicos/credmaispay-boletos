#!/bin/sh
# Limpeza de QA SOMENTE pelos IDs de uma execução (saída "IDS {...}" da suíte), em uma transação, com contagem antes e depois.
# Uso: cleanup-ids.sh <contêiner-do-banco> '<lojas separadas por vírgula>' '<usuários separados por vírgula>'
# Deriva de cleanup.sql trocando só a seleção por prefixo pela seleção por ID.
set -eu
db="$1"; stores="$2"; users="$3"
case "$stores$users" in *[!0-9a-f,-]*) echo "IDs inválidos" >&2; exit 2;; esac
dir="$(dirname "$0")"
sed -e "s#where slug like 'loja-teste-qa%' or slug like 'loja-sandbox-asaas-%';#where id = any(string_to_array('$stores', ',')::uuid[]);#" \
    -e "s#where email like 'qa-%@example.com';#where id = any(string_to_array('$users', ',')::uuid[]);#" \
    -e "s#or store_slug like 'loja-teste-qa%' or store_slug like 'loja-sandbox-asaas-%'#or store_slug in (select slug from public.stores where id in (select id from qa_stores))#" \
    -e "s#from public.stores where slug like 'loja-teste-qa%' or slug like 'loja-sandbox-asaas-%'#from public.stores where id = any(string_to_array('$stores', ',')::uuid[])#g" \
    -e "s#from auth.users where email like 'qa-%@example.com'#from auth.users where id = any(string_to_array('$users', ',')::uuid[])#g" "$dir/cleanup.sql" > /tmp/cleanup-ids.$$.sql
if grep -n "loja-teste-qa%\|loja-sandbox-asaas-%\|qa-%@example" /tmp/cleanup-ids.$$.sql; then echo "sobrou filtro por prefixo" >&2; rm -f /tmp/cleanup-ids.$$.sql; exit 3; fi
count() { docker exec "$db" psql -U postgres -tA -c "select 'lojas='||(select count(*) from public.stores where id = any(string_to_array('$stores', ',')::uuid[]))||' usuarios='||(select count(*) from auth.users where id = any(string_to_array('$users', ',')::uuid[]))||' propostas='||(select count(*) from public.applications where store_id = any(string_to_array('$stores', ',')::uuid[]))||' verificacoes='||(select count(*) from public.application_identity_checks where store_id = any(string_to_array('$stores', ',')::uuid[]))||' paginas='||(select count(*) from public.application_document_pages where store_id = any(string_to_array('$stores', ',')::uuid[]))"; }
echo "antes:  $(count)"
docker exec -i "$db" psql -U postgres -v ON_ERROR_STOP=1 --single-transaction -q < /tmp/cleanup-ids.$$.sql > /dev/null
echo "depois: $(count)"
rm -f /tmp/cleanup-ids.$$.sql
