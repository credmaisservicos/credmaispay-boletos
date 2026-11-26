import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import * as zod from "zod";
import { loadTs } from "./_ts-module.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("setting the password shows the account e-mail as the username and opens the panel with a full navigation", () => {
  const form = read("src/components/set-password-form.tsx");
  assert.match(form, /name="username" type="email" autoComplete="username" value=\{email\} readOnly/);
  assert.match(form, /window\.location\.assign\("\/inicio"\)/);
  assert.doesNotMatch(form, /router\.replace/);
  assert.match(read("src/app/definir-senha/page.tsx"), /<SetPasswordForm email=\{email\} \/>/);
  // /inicio is the single role router: store users land on /loja (or the unit choice), operators and field agents on theirs.
  assert.match(read("src/app/inicio/page.tsx"), /redirect\(context\.unit\.needsChoice \? "\/unidades" : "\/loja"\)/);
});

test("the invite link reaches the password screen: GET only forwards, the button POST spends the token", () => {
  const confirm = read("src/app/auth/confirm/route.ts");
  assert.match(confirm, /new URL\("\/auth\/confirmar", origin\)/);
  assert.match(confirm, /NextResponse\.redirect\(new URL\("\/definir-senha", origin\), 303\)/);
  assert.match(read("public/email-templates/invite.html"), /href="\{\{ \.RedirectTo \}\}\?token_hash=\{\{ \.TokenHash \}\}&type=invite"/);
  assert.match(read("public/email-templates/invite.html"), /\{\{ \.Email \}\}/);
});

test("only the session that confirmed an e-mail link can continue after a repeated confirmation", async (t) => {
  t.mock.method(Date, "now", () => 1_800_000_000_000);
  const previousSecret = process.env.SUPABASE_SECRET_KEY;
  process.env.SUPABASE_SECRET_KEY = "test-only-link-receipt-signing-key";
  t.after(() => {
    if (previousSecret === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = previousSecret;
  });
  const require = createRequire(import.meta.url);
  const { NextRequest } = require("next/server");
  const origin = "https://example.test";
  const invitedUser = { id: "invited-user" }, otherUser = { id: "other-user" };
  let currentUser = otherUser, firstConfirmation = false;
  const auth = {
    verifyOtp: async () => firstConfirmation
      ? { error: null, data: { user: invitedUser } }
      : { error: new Error("invalid or already used"), data: { user: null } },
    getUser: async () => ({ data: { user: currentUser } }),
  };
  const load = (path) => {
    const source = ts.transpileModule(read(path), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText;
    const loaded = { exports: {} };
    new Function("require", "module", "exports", source)((name) => {
      if (name === "server-only") return {};
      if (name === "@/lib/security/secret") return load("src/lib/security/secret.ts");
      if (name === "@/lib/public-origin") return { publicOrigin: () => origin };
      if (name === "@/lib/supabase/server") return { createSupabaseServerClient: async () => ({ auth }) };
      return require(name);
    }, loaded, loaded.exports);
    return loaded.exports;
  };
  const { POST } = load("src/app/auth/confirm/route.ts");
  const post = (cookie = "", token = "test_invite_token", type = "invite") => POST(new NextRequest(origin + "/auth/confirm", {
    method: "POST", headers: { origin, cookie }, body: new URLSearchParams({ token_hash: token, type }),
  }));
  const resultPath = async (response) => {
    const redirect = await response;
    assert.equal(redirect.status, 303);
    return new URL(redirect.headers.get("location")).pathname;
  };
  assert.equal(await resultPath(post()), "/auth/erro");

  firstConfirmation = true;
  const confirmed = await post();
  assert.equal(await resultPath(confirmed), "/definir-senha");
  const receipt = confirmed.headers.get("set-cookie");
  assert.match(receipt, /HttpOnly/i);
  const cookie = receipt.split(";")[0];

  firstConfirmation = false;
  assert.equal(await resultPath(post(cookie)), "/auth/erro");
  currentUser = invitedUser;
  assert.equal(await resultPath(post(cookie)), "/definir-senha");
  assert.equal(await resultPath(post(cookie, "other_invite_token")), "/auth/erro");
  assert.equal(await resultPath(post(cookie, "test_invite_token", "recovery")), "/auth/erro");
  t.mock.method(Date, "now", () => 1_800_003_600_000);
  assert.equal(await resultPath(post(cookie)), "/auth/erro");
});

test("login normalizes the typed e-mail and tells which e-mail is the store login", () => {
  const login = read("src/app/entrar/login-form.tsx");
  assert.match(login, /email: String\(form\.get\("email"\) \?\? ""\)\.trim\(\)\.toLowerCase\(\)/);
  assert.match(login, /Use o e-mail que recebeu o convite desta loja/);
});

test("a targeted branch invite tells the recipient to use the invited e-mail as the responsible e-mail", () => {
  const signup = read("src/app/actions/store-signup.ts");
  assert.match(signup, /informe \$\{targetEmail\} como e-mail do responsável/);
  assert.match(signup, /use o mesmo endereço que recebeu este convite/);
});

test("store invitation explains a single login for linked units and offers recovery for expired links", () => {
  const email = read("public/email-templates/invite.html");
  assert.match(email, /unidades vinculadas/);
  assert.doesNotMatch(email, /próprio login|boletos/);
  assert.match(read("src/app/entrar/page.tsx"), /convite: .*use “Esqueci minha senha”/);
  const expired = read("src/app/auth/erro/page.tsx");
  assert.match(expired, /href="\/recuperar-senha"/);
  assert.match(expired, /e-mail que recebeu o convite/);
});

test("a rejected signup logs an unconfirmed email after the administrative decision", async () => {
  const requestId = "22222222-2222-4222-8222-222222222222";
  const jobs = [], warnings = [], deliveries = [];
  const settings = { data: { data: { responsible_email: "loja@example.invalid", name: "Loja Exemplo" } }, error: null };
  const query = { select: () => query, eq: () => query, maybeSingle: async () => settings };
  const { rejectStoreSignup } = loadTs("src/app/actions/store-signup.ts", {
    zod,
    "next/cache": { revalidatePath() {} },
    "next/server": { after: task => jobs.push(task) },
    "next/navigation": { redirect: href => { throw Error(href); } },
    "@/lib/auth/access": { getAccessContext: async () => ({ membership: { active: true, role: "operator", operator_role: "admin" },
      client: { from: () => query, rpc: async () => ({ error: null }) } }) },
    "@/lib/operator/permissions": { operatorCan: () => true },
    "@/lib/logger": { logger: { warn: details => warnings.push(details) } },
    "@/lib/messages/welcome": { sendCustomerMessage: async message => {
      deliveries.push(message);
      return { email: false, whatsapp: false };
    } },
  });
  const form = new FormData();
  form.set("request_id", requestId);
  form.set("reason", "Cadastro precisa de nova conferência.");
  await assert.rejects(rejectStoreSignup(form), /recusado=1/);
  assert.equal(jobs.length, 1);
  await jobs[0]();
  assert.equal(deliveries[0].idempotencyKey, `credmaispay-signup-rejected-${requestId}`);
  assert.deepEqual(warnings, [{ requestId }]);
});
