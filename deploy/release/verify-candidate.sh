#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
release_tools=$(dirname -- "$(realpath -- "$0")")
source "$release_tools/common.sh"

if [ "$#" -ne 1 ]; then echo "Usage: verify-candidate.sh RELEASE_DIR" >&2; exit 2; fi
read_release "$1"
check_artifact

if [ "$artifact_format" = complete ] && [ -n "$runtime_revision" ]; then
  runtime_image=crediario-boletos:release-${runtime_revision:0:12}
  test "$(image_revision "$runtime_image")" = "$runtime_revision"
  test "$(inspect_image '{{.Os}}/{{.Architecture}}' "$runtime_image")" = linux/amd64
  python3 -I -c '
import json, sys
parent, candidate = map(json.loads, sys.argv[1:])
assert parent and len(candidate) > len(parent) and candidate[:len(parent)] == parent, "candidate layers do not match the runtime base"
' "$(inspect_image '{{json .RootFS.Layers}}' "$runtime_image")" "$(inspect_image '{{json .RootFS.Layers}}' "$digest")"
fi

if [ "$artifact_format" = overlay-v1 ]; then
  published_image=crediario-boletos:release-${base_revision:0:12}
  test "$(image_revision "$published_image")" = "$base_revision"
  test "$(inspect_image '{{.Id}}' "$published_image")" = "$overlay_base_image"
  python3 -I - "$overlay_base_image" "$digest" <<'PY'
import json, subprocess, sys

base, candidate = json.loads(subprocess.check_output(["docker", "image", "inspect", *sys.argv[1:]]))
assert all((image["Os"], image["Architecture"]) == ("linux", "amd64") for image in (base, candidate))
layers = base["RootFS"]["Layers"]
assert layers and candidate["RootFS"]["Layers"][:len(layers)] == layers, "candidate does not derive from the published image"
for image in (base, candidate):
    image["Config"]["Labels"].pop("org.opencontainers.image.revision")
    image["Config"]["Labels"].pop("coolify.managed", None)
assert base["Config"] == candidate["Config"], "candidate changes the published runtime configuration"
PY
  docker run --pull never --rm --network none --read-only --no-healthcheck --memory 256m --entrypoint node -i "$digest" - "$runtime_tree_sha" < "$release_tools/verify-overlay.cjs"
fi

if [ "$artifact_format" = overlay-v1 ] || { [ -n "$runtime_revision" ] && [ "$runtime_revision" != "$base_revision" ]; }; then
  published_image=crediario-boletos:release-${base_revision:0:12}
  test "$(image_revision "$published_image")" = "$base_revision"

  runtime_files_sha() {
    docker run --pull never --rm --network none --no-healthcheck --memory 256m --entrypoint node -i "$1" - <<'JS'
const { createHash } = require("node:crypto");
const { createReadStream, existsSync, lstatSync, readdirSync, readlinkSync } = require("node:fs");
const { join, relative } = require("node:path");
const root = "/app";
const hash = createHash("sha256");
async function walk(path) {
  const stat = lstatSync(path);
  hash.update(JSON.stringify([relative(root, path), stat.mode, stat.uid, stat.gid, stat.isDirectory() ? 0 : stat.size]) + "\n");
  if (stat.isDirectory()) {
    for (const name of readdirSync(path).sort()) await walk(join(path, name));
  } else if (stat.isSymbolicLink()) {
    hash.update(readlinkSync(path) + "\n");
  } else if (stat.isFile()) {
    for await (const chunk of createReadStream(path)) hash.update(chunk);
  } else {
    throw new Error("Unsupported dependency file");
  }
}
Promise.resolve().then(async () => {
  await walk(join(root, "node_modules"));
  if (existsSync(join(root, "docs"))) await walk(join(root, "docs"));
  console.log(hash.digest("hex"));
}).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
JS
  }

  published_files=$(runtime_files_sha "$published_image")
  candidate_files=$(runtime_files_sha "$digest")
  if ! [[ "$published_files" =~ ^[a-f0-9]{64}$ && "$candidate_files" == "$published_files" ]]; then
    echo "The candidate does not retain the same Linux modules and traced documents as the published release" >&2
    exit 4
  fi
fi

candidate=crediario-boletos-check-$short
preview=crediario-boletos-demo-$short
docker container inspect "$candidate" >/dev/null 2>&1 && exit 3
maintenance_active=false
if [ "$(date -u +%s)" -lt "$(date -u -d '2027-01-02T03:00:00Z' +%s)" ]; then maintenance_active=true; fi
if ! "$maintenance_active"; then docker container inspect "$preview" >/dev/null 2>&1 && exit 3; fi
envfile=$(mktemp "$PWD/check-env.XXXXXXXX")
hostfile=$(mktemp "$PWD/check-hosts.XXXXXXXX")
candidate_started=false
preview_started=false
cleanup() {
  rm -f -- "$envfile" "$hostfile"
  if "$candidate_started"; then docker rm -f "$candidate" >/dev/null 2>&1 || true; fi
  if "$preview_started"; then docker rm -f "$preview" >/dev/null 2>&1 || true; fi
}
trap cleanup EXIT
app=$(coolify_container x9b64rxmrc4pq6e6smuakwiv app)
docker inspect "$app" --format '{{json .Config.Env}}' |
  python3 -I -c '
import json, os, re, sys
from urllib.parse import urlsplit
env = dict(item.split("=", 1) for item in json.load(sys.stdin) if "=" in item)
required = ("ADMIN_HOST", "STORE_HOST", "CUSTOMER_HOST", "APP_URL", "PUBLIC_SITE_URL", "PUBLIC_API_URL", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY")
optional = ("ADMIN_HOST_ALIASES", "STORE_HOST_ALIASES", "SUPABASE_INTERNAL_URL", "SUPABASE_REST_INTERNAL_URL", "SUPABASE_AUTH_INTERNAL_URL")
overrides = ("ADMIN_HOST", "ADMIN_HOST_ALIASES", "STORE_HOST", "STORE_HOST_ALIASES", "CUSTOMER_HOST", "APP_URL", "PUBLIC_SITE_URL", "PUBLIC_API_URL", "NEXT_PUBLIC_SUPABASE_URL")
for key in overrides:
    if os.environ.get(key):
        env[key] = os.environ[key]
assert all(env.get(key) for key in required), "candidate configuration is incomplete"
hostname = re.compile(r"(?=.{1,253}\Z)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*\Z", re.IGNORECASE)
for key in ("ADMIN_HOST", "STORE_HOST", "CUSTOMER_HOST", "ADMIN_HOST_ALIASES", "STORE_HOST_ALIASES"):
    for value in env.get(key, "").split(","):
        if value:
            assert hostname.fullmatch(value.strip()), "invalid host: " + key
for key in ("APP_URL", "PUBLIC_SITE_URL", "PUBLIC_API_URL", "NEXT_PUBLIC_SUPABASE_URL"):
    parsed = urlsplit(env[key])
    assert parsed.scheme == "https" and parsed.hostname and hostname.fullmatch(parsed.hostname), "invalid URL: " + key
    assert parsed.path in ("", "/") and not parsed.query and not parsed.fragment and parsed.port is None, "URL must be an HTTPS origin: " + key
for key in (*required, *optional):
    value = env.get(key)
    if value:
        assert isinstance(value, str) and "\r" not in value and "\n" not in value, key
        print(key + "=" + value)
hosts = (
    urlsplit(env["PUBLIC_SITE_URL"]).hostname,
    env["CUSTOMER_HOST"],
    env["ADMIN_HOST"],
    env["STORE_HOST"],
    *env.get("ADMIN_HOST_ALIASES", "").split(","),
    *env.get("STORE_HOST_ALIASES", "").split(","),
    "adminboletos.sejacredmais.com",
    "crediario.sejacredmais.com",
)
open(sys.argv[1], "w", encoding="utf-8").write("\n".join(host for host in hosts if host) + "\n")
print("ENABLE_PRODUCTION_DEMO_PREVIEW=false")
' "$hostfile" > "$envfile"

docker run --pull never --network none --env-file "$envfile" \
  --memory 512m --name "$candidate" --detach "$digest" >/dev/null
candidate_started=true
rm -f -- "$envfile"

wait_for_http() {
  local container=$1 route=$2
  for _ in $(seq 1 36); do
    if docker exec "$container" wget -qO- -T 4 "http://127.0.0.1:3000$route" >/dev/null 2>&1; then return 0; fi
    test "$(docker inspect --format '{{.State.Running}}' "$container")" = true || break
    sleep 2
  done
  return 1
}

wait_for_http "$candidate" /entrar
test "$(docker exec "$candidate" cat /app/.next/BUILD_ID)" = "$build_id"
mapfile -t candidate_hosts < "$hostfile"
site_host=${candidate_hosts[0]}
customer_host=${candidate_hosts[1]}
admin_host=${candidate_hosts[2]}
check_internal_login "$candidate" "${candidate_hosts[@]:2}"
docker exec -i "$candidate" node - "$site_host" "$customer_host" "$admin_host" <<'JS'
const assert = require("node:assert/strict");
const [siteHost, customerHost, adminHost] = process.argv.slice(2);
async function check() {
  const site = await fetch("http://127.0.0.1:3000/", { headers: { "x-forwarded-host": siteHost }, signal: AbortSignal.timeout(8_000) });
  assert.equal(site.status, 200, siteHost + " public root");
  assert.match(await site.text(), /CredCompras/);
  const customer = await fetch("http://127.0.0.1:3000/cliente", { headers: { "x-forwarded-host": customerHost }, signal: AbortSignal.timeout(8_000) });
  assert.equal(customer.status, 200, customerHost + " customer portal");
  const operator = await fetch("http://127.0.0.1:3000/operador/saude", { headers: { "x-forwarded-host": adminHost }, redirect: "manual", signal: AbortSignal.timeout(8_000) });
  assert.equal(operator.status, 307);
  assert.match(operator.headers.get("location"), /\/entrar(?:$|\?)/);
  console.log(siteHost + " public root HTTP 200");
  console.log(customerHost + " customer portal HTTP 200");
  console.log(adminHost + " operator authorization redirect HTTP 307");
}
check().catch((error) => { console.error(error.message); process.exitCode = 1; });
JS
if "$maintenance_active"; then
  docker exec -i "$candidate" node - <<'JS'
const assert = require("node:assert/strict");
async function check() {
  const response = await fetch("http://127.0.0.1:3000/recesso", { signal: AbortSignal.timeout(8_000) });
  assert.equal(response.status, 200, "maintenance page");
  const html = await response.text();
  assert.ok(html.includes("SISTEMA EM MANUTENÇÃO"), "maintenance marker");
  assert.ok(html.includes("2027"), "year-end reopening date");
  console.log("Candidate maintenance page HTTP 200");
}
check().catch((error) => { console.error(error.message); process.exitCode = 1; });
JS
  printf 'Demo previews skipped while year-end maintenance is active\n'
else
  docker rm -f "$candidate" >/dev/null
  candidate_started=false
  docker run --pull never --network none --no-healthcheck --memory 512m --name "$preview" --detach \
    -e ENABLE_PRODUCTION_DEMO_PREVIEW=true -e APP_URL=https://preview.example.invalid "$digest" >/dev/null
  preview_started=true
  wait_for_http "$preview" /entrar
  docker exec -i "$preview" node - <<'JS'
const assert = require("node:assert/strict");
async function check() {
  for (const [path, role, marker] of [
    ["/operador/saude", "operator", "Monitoramento do sistema"],
    ["/operador/painel", "operator", "Painel gerencial"],
    ["/loja", "store_admin", 'id="store-next-actions"'],
    ["/rua", "field_agent", "Fichas enviadas"],
  ]) {
    const headers = { cookie: "cmp_preview_role=" + role + "; cmp_preview_browser=1" };
    const reply = await fetch("http://127.0.0.1:3000" + path, { headers, redirect: "manual", signal: AbortSignal.timeout(12_000) });
    assert.equal(reply.status, 200, path);
    assert.ok((await reply.text()).includes(marker), path);
    console.log("Isolated preview " + path + " HTTP 200");
  }
}
check().catch((error) => { console.error(error.message); process.exitCode = 1; });
JS
fi
if "$candidate_started"; then
  docker rm -f "$candidate" >/dev/null
  candidate_started=false
fi
printf '%s\n' "$digest" > candidate-verified.txt
