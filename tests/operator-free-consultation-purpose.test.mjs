import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { readSource } from "./_source.mjs";

const read = (path) => readSource(new URL(`../${path}`, import.meta.url));

test("the core operator consultation function matches the UI purpose allowlist", () => {
  const ui = read("src/components/bureau/consult-form.tsx");
  const choices = ui.match(/<select id="bureau-purpose"[\s\S]*?\{\[([^\]]+)\]\.map\(\(purpose\)/)?.[1];
  assert.ok(choices, "could not find the operator purpose choices in the form");
  const uiPurposes = [...choices.matchAll(/"([^"]+)"/g)].map((match) => match[1]);

  const migrations = readdirSync(new URL("../supabase/migrations/", import.meta.url))
    .filter((name) => name.endsWith(".sql"))
    .sort()
    .map((name) => read(`supabase/migrations/${name}`))
    .join("\n");
  const rpcFunctions = [...migrations.matchAll(/create(?: or replace)? function public\.start_operator_free_consultation\s*\(\s*p_request_nonce uuid,[\s\S]*?\$\$;/gi)];
  assert.ok(rpcFunctions.length, "could not find the nonce-protected operator RPC used by the application");
  const rpc = rpcFunctions.at(-1)[0];
  const allowlist = rpc.match(/if v_purpose not in \(([\s\S]*?)\) then raise exception 'finalidade_invalida'/i)?.[1];
  assert.ok(allowlist, "the application RPC must reject purposes outside its allowlist");
  assert.match(rpc, /claim_bureau_consultation_request/, "purpose validation must keep request idempotency");
  assert.match(rpc, /finish_bureau_consultation_request/, "successful calls must finish the idempotency claim");

  const databasePurposes = [...allowlist.matchAll(/'([^']+)'/g)].map((match) => match[1]);
  assert.equal(uiPurposes.length, 4);
  assert.deepEqual(databasePurposes, uiPurposes);
});
