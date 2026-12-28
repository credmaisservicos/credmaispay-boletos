#!/usr/bin/env bash
# Sourced by the two release entry points on credmais-vps.

read_release() {
  local path expected_name
  path=$(realpath -e -- "$1")
  [[ "$path" =~ ^/opt/crediario/releases/[a-f0-9]{12}$ ]]
  cd "$path"
  local -a fields
  mapfile -t fields < <(python3 -I - <<'PY'
import json
import re

with open("manifest.json", encoding="utf-8") as stream:
    manifest = json.load(stream)

base, commit, artifact = (manifest[key] for key in ("base", "commit", "artifactSha256"))
runtime = manifest.get("runtimeBase", "")
build = manifest["buildId"]
staging_previous = manifest.get("stagingPreviousRevision", "")
legacy = manifest.get("legacyProductionBaseline", {})
legacy_revision = legacy.get("revision", "")
legacy_image = legacy.get("imageDigest", "")
legacy_build = legacy.get("buildId", "")
legacy_manifest = legacy.get("manifestSha256", "")
artifact_format = manifest.get("artifactFormat", "complete")
base_image = runtime_tree = ""
if artifact_format == "overlay-v1":
    assert runtime == base
    base_image = manifest["baseImage"]
    runtime_tree = manifest["runtimeTreeSha256"]
    assert re.fullmatch("sha256:[0-9a-f]{64}", base_image)
    assert re.fullmatch("[0-9a-f]{64}", runtime_tree)
    assert re.fullmatch("[0-9a-f]{64}", manifest["fullArtifactSha256"])
else:
    assert artifact_format == "complete"
assert all(re.fullmatch("[0-9a-f]{40}", sha) for sha in (base, commit))
if "runtimeBase" in manifest:
    assert re.fullmatch("[0-9a-f]{40}", runtime)
assert not staging_previous or re.fullmatch("[0-9a-f]{40}", staging_previous)
assert not any((legacy_revision, legacy_image, legacy_build)) or (
    re.fullmatch("[0-9a-f]{40}", legacy_revision)
    and legacy_revision == base
    and re.fullmatch("sha256:[0-9a-f]{64}", legacy_image)
    and re.fullmatch("[A-Za-z0-9_-]{8,64}", legacy_build)
    and re.fullmatch("[0-9a-f]{64}", legacy_manifest)
)
assert re.fullmatch("[0-9a-f]{64}", artifact) and re.fullmatch("[A-Za-z0-9_-]{8,64}", build)
assert manifest["dryRun"] is False
assert manifest["image"] == "crediario-boletos:release-" + commit[:12]
migrations = []
versions = []
for item in manifest["migrations"]:
    path, digest = item["path"], item["sha256"]
    match = re.fullmatch(r"supabase/migrations/([0-9]{12})_[a-z0-9_]+\.sql", path)
    assert match and re.fullmatch("[0-9a-f]{64}", digest)
    versions.append(match.group(1))
    migrations.append(digest + "  " + path.rsplit("/", 1)[1])
assert versions == sorted(set(versions))
print(base, commit, build, artifact, runtime, artifact_format, base_image, runtime_tree,
      staging_previous or "-", legacy_revision or "-", legacy_image or "-", legacy_build or "-", legacy_manifest or "-", *migrations, sep="\n")
PY
  )
  test "${#fields[@]}" -ge 13
  base_revision=${fields[0]}
  revision=${fields[1]}
  build_id=${fields[2]}
  artifact_sha=${fields[3]}
  runtime_revision=${fields[4]}
  artifact_format=${fields[5]}
  overlay_base_image=${fields[6]}
  runtime_tree_sha=${fields[7]}
  staging_previous_revision=${fields[8]:-}
  legacy_production_revision=${fields[9]:-}
  legacy_production_image=${fields[10]:-}
  legacy_production_build_id=${fields[11]:-}
  legacy_production_manifest_sha=${fields[12]:-}
  [ "$staging_previous_revision" != - ] || staging_previous_revision=
  [ "$legacy_production_revision" != - ] || legacy_production_revision=
  [ "$legacy_production_image" != - ] || legacy_production_image=
  [ "$legacy_production_build_id" != - ] || legacy_production_build_id=
  [ "$legacy_production_manifest_sha" != - ] || legacy_production_manifest_sha=
  short=${revision:0:12}
  image=crediario-boletos:release-$short
  expected_name=${path##*/}
  test "$short" = "$expected_name"
  migrations=("${fields[@]:13}")
}

inspect_image() {
  docker image inspect --format "$1" "$2"
}

coolify_container() {
  local service_uuid=$1 subname=$2
  local -a names
  mapfile -t names < <(docker ps --filter "label=coolify.serviceUuid=$service_uuid" --filter "label=coolify.service.subName=$subname" --format '{{.Names}}')
  if [ "${#names[@]}" -ne 1 ]; then
    printf 'Expected one running Coolify container for %s/%s; found %s.\n' "$service_uuid" "$subname" "${#names[@]}" >&2
    return 1
  fi
  printf '%s\n' "${names[0]}"
}

coolify_deploy_application() {
  local application_uuid=$1
  [[ "$application_uuid" =~ ^[a-z0-9]{24}$ ]] || return 2
  local expression="App\\Actions\\Service\\DeployServiceApplication::dispatch(App\\Models\\ServiceApplication::where('uuid', '$application_uuid')->firstOrFail());"
  docker exec coolify php artisan tinker --execute="$expression" >/dev/null
}

image_revision() {
  inspect_image '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$1"
}

check_artifact() {
  local artifact=app.tar.gz
  if [ "$artifact_format" = overlay-v1 ]; then artifact=app.overlay.tar.gz; fi
  printf '%s  %s\n' "$artifact_sha" "$artifact" | sha256sum -c --strict -
  test "$(image_revision "$image")" = "$revision"
  digest=$(inspect_image '{{.Id}}' "$image")
}

check_release_backup() {
  local directory=$1 record=$2 snapshot name
  snapshot=$(cat "$record")
  name=${snapshot##*/}
  test "${snapshot%/*}" = "$directory"
  [[ "$name" =~ ^pre-$short-[0-9]{8}T[0-9]{6}Z\.sql\.gz$ ]]
  gzip -t "$snapshot"
  sha256sum -c "$snapshot.sha256"
}

release_backup() {
  local db=$1 directory=$2 record=$3 snapshot
  if [ ! -s "$record" ]; then
    mkdir -p -- "$directory"
    snapshot="$directory/pre-$short-$(date -u +%Y%m%dT%H%M%SZ).sql.gz"
    test ! -e "$snapshot"
    docker exec -u postgres "$db" pg_dumpall -U postgres | gzip -1 > "$snapshot.partial"
    test -s "$snapshot.partial"
    gzip -t "$snapshot.partial"
    mv -- "$snapshot.partial" "$snapshot"
    sha256sum "$snapshot" > "$snapshot.sha256"
    printf '%s\n' "$snapshot" > "$record"
  fi
  check_release_backup "$directory" "$record"
}

ready() {
  local container=$1 expected=$2
  test "$(docker inspect --format '{{.Image}}' "$container")" = "$expected" &&
    test "$(docker inspect --format '{{.State.Health.Status}}' "$container")" = healthy &&
    test "$(docker exec "$container" wget -qO- -T 7 http://127.0.0.1:3000/api/ready)" = '{"ready":true}'
}

check_internal_login() {
  local container=$1
  shift
  docker exec -i "$container" node - "$@" <<'JS'
const assert = require("node:assert/strict");
const base = "http://127.0.0.1:3000";

async function check() {
  for (const host of process.argv.slice(2)) {
    const options = { headers: { "x-forwarded-host": host }, redirect: "manual", signal: AbortSignal.timeout(8_000) };
    const response = await fetch(base + "/entrar", options);
    assert.equal(response.status, 200, host + " login");
    const html = await response.text();
    const maintenance = Date.now() < Date.parse("2027-01-02T03:00:00Z")
      && ((html.includes("Um breve descanso") && html.includes("Feliz Natal"))
        || (html.includes("SISTEMA EM MANUTENÇÃO") && html.includes("2027")));
    assert.ok(html.includes('class="auth-page"') || maintenance, host + " login or maintenance page");
    const css = html.match(/href="(\/_next\/static\/[^"]+\.css)"/);
    assert.ok(css, host + " CSS");
    assert.equal((await fetch(base + css[1], options)).status, 200);
    console.log(host + " login and CSS HTTP 200");
  }
}

check().catch((error) => { console.error(error.message); process.exitCode = 1; });
JS
}
