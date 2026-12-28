import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { readSource } from "./_source.mjs";

test("cron defers bearer expansion to the shell inside the app container", () => {
  const cron = readFileSync(new URL("../deploy/cron.sh", import.meta.url), "utf8");
  const invocation = cron.match(/docker exec([^\r\n]+)/)?.[1];
  assert.ok(invocation, "cron invokes docker exec");
  const [execArgs, request] = invocation.split(" sh -c ", 2);
  assert.ok(request, "cron runs the request inside the app container");
  assert.doesNotMatch(execArgs, /\$(?!APP_CONTAINER\b)[A-Z_][A-Z0-9_]*/i, "docker argv contains no expanded host environment value");
  assert.match(request, /Authorization: Bearer \\\$CRON_SECRET/);
  assert.match(cron, /call\(\) \([\s\S]*\$LOCK_DIR\/\$\{1##\*\/\}\.lock[\s\S]*flock -n 9/, "each cron has its own lock");
});

test("a slow monthly report cannot serialize critical jobs", () => {
  const cron = readFileSync(new URL("../deploy/cron.sh", import.meta.url), "utf8");
  for (const job of ["resumos", "notificacoes", "boletos", "repasses"]) assert.match(cron, new RegExp(`call /api/cron/${job} &`));
  assert.doesNotMatch(cron, /\/tmp\/crediario-boletos-cron\.lock/);
  const reminders = readSource(new URL("../src/app/api/cron/notificacoes/route.ts", import.meta.url));
  assert.doesNotMatch(reminders, /sendMonthlyReports|claim_monthly_report_batch/);
});

test("cron calls have a finite execution limit and record timed-out calls", () => {
  const cron = readFileSync(new URL("../deploy/cron.sh", import.meta.url), "utf8");
  assert.match(cron, /timeout(?:\s+--kill-after=[^\s]+)?\s+[0-9]+s\s+docker exec/, "a stuck docker exec must not hold the batch lock forever");
  assert.match(cron, /124[^\n]*(timeout|limite)|timeout[^\n]*(124|limite)/i, "timeout must be visible in the host cron log");
});

test("production cron targets exactly one healthy Coolify app", () => {
  const cron = readFileSync(new URL("../deploy/cron.sh", import.meta.url), "utf8");
  assert.match(cron, /mapfile -t app_containers/);
  assert.match(cron, /healthy_containers\+=\("\$container"\)/);
  assert.match(cron, /\[ "\$\{#healthy_containers\[@\]\}" -ne 1 \]/);
});

test("failed production cron pause removes only the marker it created", () => {
  const pause = readFileSync(new URL("../deploy/cron-pause.sh", import.meta.url), "utf8");
  assert.match(pause, /marker_created=0[\s\S]*touch -- "\$marker"[\s\S]*marker_created=1/);
  assert.match(pause, /cleanup_failed_pause\(\)[\s\S]*\[ "\$status" -ne 0 \] && \[ "\$marker_created" = 1 \][\s\S]*rm -f -- "\$marker"/);
  assert.match(pause, /pause\) test "\$reply" = '\{"paused":true\}'; marker_created=0/);
});

test("local logs and tooling artifacts are excluded from the Docker build context", () => {
  const dockerIgnore = readSource(new URL("../.dockerignore", import.meta.url));
  assert.match(dockerIgnore, /(?:^|\s)debug\.log(?:\s|$)/);
  for (const path of [".cache", ".deploy", ".superpowers", "graphify-out", "services/vision"]) assert.match(dockerIgnore, new RegExp(`(?:^|\\s)${path.replaceAll(".", "\\.")}(?:\\s|$)`));
});

test("full QA smoke cannot report success when QA cleanup fails", () => {
  const script = readFileSync(new URL("../deploy/run-tests.sh", import.meta.url), "utf8");
  assert.match(script, /cleanup-storage\.mjs[\s\S]*\|\| \{[^}]*rc=1/);
  assert.match(script, /cleanup\.sql[\s\S]*?else[\s\S]*?rc=1/);
});

test("QA cleanup preserves the ordinary contract title when templates have no QA owner", () => {
  const cleanup = readFileSync(new URL("../tests/e2e/cleanup.sql", import.meta.url), "utf8");
  const nameFilters = [...cleanup.matchAll(/t\.body like '([^']+)'/g)].map(([, pattern]) => pattern);
  assert.ok(nameFilters.length > 0);
  assert.ok(nameFilters.every((pattern) => pattern.startsWith("QA ")));
  assert.doesNotMatch(cleanup, /body like 'CONTRATO DE COMPRA A PRAZO/i);
});

test("QA runner accepts only the dedicated staging app and database projects", () => {
  const script = readFileSync(new URL("../deploy/run-tests.sh", import.meta.url), "utf8");
  assert.match(script, /CREDIMAISPAY_TEST_PROJECT/);
  assert.match(script, /CREDIMAISPAY_TEST_APP/);
  assert.match(script, /CREDIMAISPAY_TEST_DB/);
  assert.match(script, /com\.docker\.compose\.project/);
  assert.match(script, /crediario-boletos-app/);
  assert.match(script, /crediario_supabase-db-1/);
  assert.match(script, /crediario_staging_app/);
  assert.match(script, /crediario_staging/);
  assert.match(script, /APP_PROJECT_EXPECTED/);
  assert.match(script, /DB_PROJECT_EXPECTED/);
});

test("staging activation recreates the app in its own Compose project", () => {
  const script = readFileSync(new URL("../deploy/release/activate.sh", import.meta.url), "utf8");
  assert.match(script, /staging\)\s+compose=\/opt\/crediario-staging\s+compose_project=crediario_staging_app/);
});

test("activation forces Compose to use the stable tag's newly selected digest", () => {
  const script = readFileSync(new URL("../deploy/release/activate.sh", import.meta.url), "utf8");
  const apply = script.slice(script.indexOf("apply_image() {"), script.indexOf("\nrestore() {"));
  assert.equal([...apply.matchAll(/--force-recreate/g)].length, 2);
});

test("production customer portal checks its actual customer login markup on new and legacy hosts", () => {
  const script = readFileSync(new URL("../deploy/release/activate.sh", import.meta.url), "utf8");
  assert.match(script, /https:\/\/cliente\.credcompras\.com\/cliente'[\s\S]*?grep -Fq 'class="auth-page capp-login"'/);
  assert.match(script, /https:\/\/crediario\.sejacredmais\.com\/cliente'[\s\S]*?grep -Fq 'class="auth-page capp-login"'/);
});

test("production activation accepts only the explicit partner API maintenance response before its cutoff", () => {
  const script = readFileSync(new URL("../deploy/release/activate.sh", import.meta.url), "utf8");
  const check = script.slice(script.indexOf("api.credcompras.com/api/v1/openapi.json"), script.indexOf("for api_host in"));
  assert.match(check, /status.*= 200/);
  assert.match(check, /2027-01-02T03:00:00Z/);
  assert.match(check, /status.*= 503/);
  assert.match(check, /system_maintenance/);
  assert.match(script, /curl --max-time 10 --retry 1 --retry-max-time 2 .*api\.credcompras\.com\/api\/v1\/openapi\.json/);
  assert.match(check, /Partner OpenAPI returned unexpected HTTP/);
});

test("release checks recognize the year-end maintenance screen and defer demo previews until it ends", () => {
  const common = readFileSync(new URL("../deploy/release/common.sh", import.meta.url), "utf8");
  const activate = readFileSync(new URL("../deploy/release/activate.sh", import.meta.url), "utf8");
  const verify = readFileSync(new URL("../deploy/release/verify-candidate.sh", import.meta.url), "utf8");
  assert.match(common, /headers: \{ "x-forwarded-host": host \}/);
  assert.match(verify, /headers: \{ "x-forwarded-host": siteHost \}/);
  assert.match(verify, /headers: \{ "x-forwarded-host": customerHost \}/);
  assert.match(verify, /headers: \{ "x-forwarded-host": adminHost \}/);
  assert.match(common, /Date\.now\(\) < Date\.parse\("2027-01-02T03:00:00Z"\)[\s\S]*SISTEMA EM MANUTENÇÃO[\s\S]*html\.includes\("2027"\)/);
  assert.match(activate, /date -u -d '2027-01-02T03:00:00Z' \+%s[\s\S]*SISTEMA EM MANUTENÇÃO[\s\S]*grep -Fq '2027'/);
  assert.match(verify, /2027-01-02T03:00:00Z[\s\S]*if "\$maintenance_active"; then[\s\S]*docker exec -i "\$candidate"[\s\S]*\/recesso[\s\S]*SISTEMA EM MANUTENÇÃO[\s\S]*Demo previews skipped[\s\S]*else[\s\S]*docker rm -f "\$candidate"[\s\S]*ENABLE_PRODUCTION_DEMO_PREVIEW=true[\s\S]*fi[\s\S]*if "\$candidate_started"; then[\s\S]*docker rm -f "\$candidate"/);
});

test("legacy Coolify baseline requires the exact production digest, BUILD_ID and archived manifest", () => {
  const activate = readFileSync(new URL("../deploy/release/activate.sh", import.meta.url), "utf8");
  const common = readFileSync(new URL("../deploy/release/common.sh", import.meta.url), "utf8");
  const prepare = readFileSync(new URL("../deploy/release/prepare.py", import.meta.url), "utf8");
  assert.match(activate, /\[ \"\$current\" = \"\$legacy_production_image\" \]/);
  assert.match(activate, /docker run --pull never --rm --network none --read-only --no-healthcheck --entrypoint cat/);
  assert.match(activate, /\[ \"\$legacy_production_revision\" = \"\$base_revision\" \]/);
  assert.match(activate, /Rollback image does not match a recorded baseline/);
  assert.match(activate, /verify_legacy_manifest/);
  assert.match(activate, /expected_revision.*staging_previous_revision/);
  assert.match(common, /legacy_revision == base/);
  assert.match(common, /staging_previous or "-"/);
  assert.match(common, /fields\[@\]:13/);
  assert.match(prepare, /legacy_production_revision != base/);
  assert.match(prepare, /legacy_manifest.get\("commit"\)/);
  assert.match(prepare, /legacy_manifest.get\("buildId"\)/);
  assert.match(prepare, /merge-base.*base, staging_previous/);
  assert.match(prepare, /merge-base.*staging_previous, commit/);
});

test("candidate verification allows public host overrides while keeping secrets from the active app", () => {
  const script = readFileSync(new URL("../deploy/release/verify-candidate.sh", import.meta.url), "utf8");
  const validator = script.slice(script.indexOf('docker inspect "$app"'));
  const source = validator.match(/python3 -I -c '\r?\n([\s\S]*?)\r?\n' "\$hostfile" > "\$envfile"/)?.[1];
  assert.ok(source, "candidate environment validator exists");
  const dir = mkdtempSync(join(tmpdir(), "crediario-candidate-env-"));
  try {
    const hostFile = join(dir, "hosts.txt");
    const active = Object.fromEntries([
      ["ADMIN_HOST", "adminboletos.sejacredmais.com"], ["STORE_HOST", "crediario.sejacredmais.com"],
      ["CUSTOMER_HOST", "cliente.sejacredmais.com"], ["APP_URL", "https://crediario.sejacredmais.com"],
      ["PUBLIC_SITE_URL", "https://sejacredmais.com"], ["PUBLIC_API_URL", "https://api.sejacredmais.com"],
      ["NEXT_PUBLIC_SUPABASE_URL", "https://api.sejacredmais.com"], ["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "public-key"],
      ["SUPABASE_SECRET_KEY", "secret-from-active"],
    ]);
    const overrides = {
      ADMIN_HOST: "admin.credcompras.com", ADMIN_HOST_ALIASES: "adminboletos.sejacredmais.com",
      STORE_HOST: "loja.credcompras.com", STORE_HOST_ALIASES: "crediario.sejacredmais.com",
      CUSTOMER_HOST: "cliente.credcompras.com", APP_URL: "https://loja.credcompras.com",
      PUBLIC_SITE_URL: "https://credcompras.com", PUBLIC_API_URL: "https://api.credcompras.com",
      NEXT_PUBLIC_SUPABASE_URL: "https://api.credcompras.com", SUPABASE_SECRET_KEY: "must-not-override",
    };
    const [python, pythonArgs] = process.platform === "win32" ? ["py", ["-3"]] : ["python3", []];
    const run = extra => spawnSync(python, [...pythonArgs, "-I", "-c", source, hostFile], {
      input: JSON.stringify(Object.entries(active).map(([key, value]) => `${key}=${value}`)),
      env: { ...process.env, ...overrides, ...extra }, encoding: "utf8",
    });
    const result = run({});
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /SUPABASE_SECRET_KEY=secret-from-active/);
    assert.doesNotMatch(result.stdout, /must-not-override/);
    assert.deepEqual(readSource(hostFile).trim().split(/\s+/), [
      "credcompras.com", "cliente.credcompras.com", "admin.credcompras.com", "loja.credcompras.com",
      "adminboletos.sejacredmais.com", "crediario.sejacredmais.com", "adminboletos.sejacredmais.com", "crediario.sejacredmais.com",
    ]);
    assert.notEqual(run({ PUBLIC_SITE_URL: "https://typo.credcompras.com/path" }).status, 0);
    assert.notEqual(run({ STORE_HOST: "https://loja.credcompras.com" }).status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  assert.match(script, /check_internal_login "\$candidate" "\$\{candidate_hosts\[@\]:2\}"/);
  assert.match(script, /siteHost \+ " public root"/);
  assert.match(script, /customerHost \+ " customer portal"/);
  assert.match(script, /docker exec -i "\$candidate" node - "\$site_host"/);
  assert.match(script, /assert\.equal\(operator\.status, 307\)/);
});

test("QA runner pins the app's public and internal Supabase targets away from production", () => {
  const script = readFileSync(new URL("../deploy/run-tests.sh", import.meta.url), "utf8");
  for (const name of [
    "CREDIMAISPAY_TEST_SUPABASE_URL",
    "CREDIMAISPAY_TEST_APP_URL",
    "CREDIMAISPAY_TEST_STORE_HOST",
    "CREDIMAISPAY_TEST_ADMIN_HOST",
    "CREDIMAISPAY_TEST_SUPABASE_INTERNAL_URL",
    "CREDIMAISPAY_TEST_SUPABASE_REST_INTERNAL_URL",
    "CREDIMAISPAY_TEST_SUPABASE_AUTH_INTERNAL_URL",
    "SUPABASE_INTERNAL_URL",
    "SUPABASE_REST_INTERNAL_URL",
    "SUPABASE_AUTH_INTERNAL_URL",
    "NEXT_PUBLIC_SUPABASE_URL",
    "APP_URL",
  ]) assert.ok(script.includes(name), `missing QA target check for ${name}`);
  for (const host of ["api.sejacredmais.com", "crediario.sejacredmais.com", "adminboletos.sejacredmais.com"])
    assert.ok(script.includes(host), `known production host must be rejected: ${host}`);
  assert.match(script, /qa_exec[\s\S]*STORE_HOST=/);
  assert.match(script, /qa_exec[\s\S]*ADMIN_HOST=/);
  assert.match(script, /CREDIMAISPAY_TEST_APP_URL.*https:\/\//);
});

test("QA runner stages E2E modules in the app container so relative imports resolve", () => {
  const script = readFileSync(new URL("../deploy/run-tests.sh", import.meta.url), "utf8");
  assert.match(script, /QA_TEST_DIR=.*crediario-qa-tests/);
  assert.ok(script.includes('docker cp "$SRC/tests/e2e/." "$APP:$QA_TEST_DIR/"'));
  assert.ok(script.includes('qa_exec node "$QA_TEST_DIR/$(basename "$f")"'));
  assert.doesNotMatch(script, /node --input-type=module - < "\$f"/);
});

test("QA runner removes root-owned staged test files with an explicit container user", () => {
  const script = readFileSync(new URL("../deploy/run-tests.sh", import.meta.url), "utf8");
  assert.match(script, /docker exec -u 0 "\$APP" rm -rf "\$QA_TEST_DIR"/);
});

test("QA runner sends smoke-test stdin through docker exec -i and sets up vision fixtures", () => {
  const script = readFileSync(new URL("../deploy/run-tests.sh", import.meta.url), "utf8");
  assert.match(script, /qa_exec_stdin\(\)\s*\{\s*docker exec -i[\s\S]*?"\$APP"/);
  assert.ok(script.includes('qa_exec_stdin node --input-type=module - < "$SRC/tests/smoke.mjs"'));
  assert.match(script, /QA_TEST_DIR="\/tmp\/crediario-qa-tests-[^\n]+"\s+QA_FIXTURES="\$QA_TEST_DIR\/fixtures"/);
  assert.ok(script.includes('docker cp "$SRC/tests/fixtures/vision/." "$APP:$QA_FIXTURES/"'));
  assert.match(script, /QA_FIXTURES=\$QA_FIXTURES/);
  assert.match(script, /QA_BASE=http:\/\/127\.0\.0\.1:3000/);
});

test("QA runner keeps browser E2E suites out of the app container loop", () => {
  const script = readFileSync(new URL("../deploy/run-tests.sh", import.meta.url), "utf8");
  assert.ok(script.includes('"$SRC"/tests/e2e/[0-2][0-9]-*.mjs'), "the app-container loop includes suites 00–29");
  assert.ok(script.includes('"$SRC"/tests/e2e/3[0-3]-*.mjs'), "the app-container loop includes suites 30–33");
  assert.doesNotMatch(script, /tests\/e2e\/\[0-9\]\[0-9\]-\*\.mjs/, "browser suites 34–39 require a real browser runner");
});

function workflowStep(source, marker) {
  const start = source.indexOf(`      - ${marker}`);
  assert.notEqual(start, -1, `${marker} exists`);
  const end = source.indexOf("\n      - ", start + 1);
  return source.slice(start, end === -1 ? source.length : end);
}

test("GitHub Actions workflows stay outside the active workflow directory", () => {
  const workflows = new URL("../.github/workflows/", import.meta.url);
  const active = existsSync(workflows) ? readdirSync(workflows) : [];
  assert.deepEqual(active.filter(name => /\.ya?ml$/i.test(name)), []);
});

for (const workflow of ["docker", "vision"]) {
  test(`${workflow} reports GHCR failure after uploading its deployment artifact`, () => {
    const source = readFileSync(new URL(`../deploy/legacy-workflows/${workflow}.yml`, import.meta.url), "utf8");
    const publish = workflowStep(source, "name: Publish registry copy");
    assert.ok(source.indexOf("uses: actions/upload-artifact@v4") < source.indexOf("name: Publish registry copy"));
    assert.doesNotMatch(publish, /continue-on-error:\s*true/);
  });

  test(`${workflow} keeps deployment image artifact retention at one day`, () => {
    const source = readFileSync(new URL(`../deploy/legacy-workflows/${workflow}.yml`, import.meta.url), "utf8");
    const artifact = workflowStep(source, "uses: actions/upload-artifact@v4");
    assert.match(artifact, /retention-days:\s*1\b/);
  });
}

test("Vision keeps the preloaded-image deployment contract", () => {
  const compose = readFileSync(new URL("../deploy/vision/docker-compose.yml", import.meta.url), "utf8");
  assert.match(compose, /pull_policy:\s*never/);
});

test("SQL fixture dependencies stay separate when the runner loads them", () => {
  const runner = readFileSync(new URL("../scripts/run-sql-tests.sh", import.meta.url), "utf8");
  assert.ok(runner.includes("tr -d '\\r'"), "the runner strips CRLF carriage returns but keeps line separators between dependencies");
  assert.doesNotMatch(runner, /tr -d '\\n'/, "deleting newlines concatenates multiple fixture filenames");
  const directory = new URL("../tests/db/", import.meta.url);
  const dependenciesFor = name => readFileSync(new URL(name, directory), "utf8").match(/^-- requires: ([^\r\n]+)$/gm)?.map(line => line.slice("-- requires: ".length)) ?? [];
  for (const name of readdirSync(directory).filter(name => name.endsWith(".sql"))) {
    for (const dependency of dependenciesFor(name)) assert.ok(existsSync(new URL(dependency, directory)), `${name} references existing fixture ${dependency}`);
  }
  assert.deepEqual(dependenciesFor("analysis-queue-paging.sql"), ["store-agenda.sql", "operator-task-queue.sql"]);
  assert.deepEqual(dependenciesFor("panel-completion.sql"), ["operator-task-queue.sql", "store-agenda.sql", "customer-timeline.sql", "field-goal-results.sql"]);
});

test("backup retention runs after a complete local snapshot and before fallible offsite transfer", () => {
  const script = readFileSync(new URL("../deploy/backup.sh", import.meta.url), "utf8");
  const complete = script.indexOf('"$snapshot/COMPLETE"');
  const retention = script.indexOf('find "$DIR" -mindepth');
  const offsite = script.indexOf('python3 "$APP/backup-offsite.py"');
  assert.ok(complete >= 0 && retention > complete && offsite > retention, "completed local backups must be retained even when offsite transfer fails");
});

for (const workflow of ["docker", "vision"]) {
  test(`${workflow} cannot publish registry tags from a manual non-main ref`, () => {
    const source = readFileSync(new URL(`../deploy/legacy-workflows/${workflow}.yml`, import.meta.url), "utf8");
    const publish = workflowStep(source, "name: Publish registry copy");
    assert.match(publish, /if:\s*github\.ref == 'refs\/heads\/main'/);
  });
}
