import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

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
  assert.match(confirm, /return NextResponse\.redirect\(new URL\("\/definir-senha", origin\), 303\)/);
  assert.match(read("public/email-templates/invite.html"), /href="\{\{ \.RedirectTo \}\}\?token_hash=\{\{ \.TokenHash \}\}&type=invite"/);
  assert.match(read("public/email-templates/invite.html"), /\{\{ \.Email \}\}/);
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
