// Native Auth invite and recovery, with a synthetic store and accounts. Links are generated without e-mail delivery.
import { randomBytes } from "node:crypto";
import { verifyQaMfa } from "./_operator-mfa.mjs";

const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL, secret = process.env.SUPABASE_SECRET_KEY;
const anon = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, host = new URL("https://" + process.env.STORE_HOST).origin;
const tag = Date.now().toString(36);
const cookieName = "sb-" + new URL(supabase).hostname.split(".")[0] + "-auth-token";
const results = [];
let userId, storeId;
const check = (name, passed) => { results.push({ name, passed: Boolean(passed) }); return passed; };
const requireCheck = (name, passed) => { if (!check(name, passed)) throw new Error(name); };
const call = async (method, path, { body, token = anon, key = anon, headers = {} } = {}) => {
  const response = await fetch(supabase + path, { method,
    headers: { apikey: key, Authorization: "Bearer " + token, "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body) });
  return { ok: response.ok, data: await response.json().catch(() => null) };
};
const service = (method, path, body) => call(method, path, { body, token: secret, key: secret, headers: { Prefer: "return=representation" } });
const pathOf = (response) => {
  const target = response.headers.get("location");
  if (!target) return "";
  const url = new URL(target, host);
  return url.origin === host ? url.pathname + url.search : "";
};
const follow = (path, cookie) => fetch(host + path, { redirect: "manual", headers: cookie ? { cookie } : {} });
const confirmLink = (hash, type, cookie) => fetch(host + "/auth/confirm", {
  method: "POST", redirect: "manual",
  headers: { origin: host, "Content-Type": "application/x-www-form-urlencoded", ...(cookie ? { cookie } : {}) },
  body: new URLSearchParams({ token_hash: hash, type }),
});
const cookieHeader = (response) => response.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
async function authSession(response) {
  const entries = new Map(cookieHeader(response).split("; ").map(pair => [pair.split("=", 1)[0], pair.slice(pair.indexOf("=") + 1)]));
  let value = entries.get(cookieName) ?? "";
  for (let index = 0; !entries.has(cookieName) && entries.has(cookieName + "." + index); index++) {
    value += entries.get(cookieName + "." + index);
  }
  const session = JSON.parse(value.startsWith("base64-") ? Buffer.from(value.slice(7), "base64url").toString() : decodeURIComponent(value));
  const user = await call("GET", "/auth/v1/user", { token: session.access_token });
  if (!user.ok || user.data?.id !== userId) throw new Error("Sessão do usuário sintético ausente");
  return { ...session, user: user.data };
}
const cookieFor = (session) => {
  const parts = ("base64-" + Buffer.from(JSON.stringify(session)).toString("base64url")).match(/.{1,3180}/g);
  return parts.map((value, i) => cookieName + (parts.length > 1 ? "." + i : "") + "=" + value).join("; ");
};

console.log("\n## Convite e recuperação com MFA");
try {
  const email = "qa-convite-" + tag + "@example.com";
  const invitation = await service("POST", "/auth/v1/admin/generate_link", { type: "invite", email, redirect_to: host + "/auth/confirm" });
  userId = invitation.data?.id ?? invitation.data?.user?.id;
  const hash = invitation.data?.hashed_token ?? invitation.data?.properties?.hashed_token;
  requireCheck("convite sintético gerado", invitation.ok && userId && hash);
  const fixture = await service("POST", "/rest/v1/stores", { name: "Loja Teste QA " + tag, slug: "loja-teste-qa-" + tag });
  storeId = fixture.data?.[0]?.id;
  requireCheck("loja sintética criada", fixture.ok && storeId);
  const membership = await service("POST", "/rest/v1/user_memberships", { user_id: userId, store_id: storeId, role: "store_admin", active: true });
  requireCheck("vínculo sintético ativo", membership.ok);

  for (const attempt of [1, 2]) {
    const scanned = await follow("/auth/confirm?token_hash=" + encodeURIComponent(hash) + "&type=invite");
    check("abrir o link (" + attempt + ") leva ao botão continuar", scanned.status === 307 && pathOf(scanned).startsWith("/auth/confirmar?token_hash="));
  }
  const landing = await follow("/auth/confirmar?token_hash=" + encodeURIComponent(hash) + "&type=invite");
  check("tela do convite com botão continuar", landing.status === 200 && (await landing.text()).includes("Aceitar o convite"));

  const first = await confirmLink(hash, "invite");
  requireCheck("continuar abre a criação de senha", first.status === 303 && pathOf(first) === "/definir-senha");
  const inviteCookies = cookieHeader(first);
  const required = await follow("/definir-senha", inviteCookies);
  requireCheck("convite conserva o retorno ao ativar MFA", pathOf(required) === "/entrar/ativar?senha=1");
  const again = await confirmLink(hash, "invite", inviteCookies);
  check("segundo clique na mesma sessão segue para a senha", again.status === 303 && pathOf(again) === "/definir-senha");
  const elsewhere = await confirmLink(hash, "invite");
  check("link usado em outra sessão mostra o erro", elsewhere.status === 303 && pathOf(elsewhere) === "/auth/erro?motivo=convite");
  const expired = await follow("/auth/erro?motivo=convite");
  check("erro oferece recuperação", expired.status === 200 && (await expired.text()).includes('href="/recuperar-senha"'));

  const forged = await fetch(host + "/auth/confirm", { method: "POST", redirect: "manual",
    headers: { origin: "https://origem-nao-autorizada.example", "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token_hash: hash, type: "invite" }),
  });
  check("envio de outra origem recusado", forged.status === 303 && pathOf(forged) === "/auth/erro?motivo=convite");

  const inviteSession = await authSession(first);
  const enrolled = await call("POST", "/auth/v1/factors", { token: inviteSession.access_token, body: { factor_type: "totp", friendly_name: "QA authenticator" } });
  const elevated = await verifyQaMfa(call, inviteSession, enrolled.data);
  const activationCounter = Math.floor(Date.now() / 30000);
  const resume = await follow("/entrar/ativar?senha=1", cookieFor(elevated));
  check("ativação retorna para a senha após o código", pathOf(resume) === "/definir-senha");
  const passwordForm = await follow("/definir-senha", cookieFor(elevated));
  requireCheck("senha liberada após MFA real", passwordForm.status === 200 && (await passwordForm.text()).includes('<h1 id="auth-title">Definir senha</h1>'));

  const initialPassword = randomBytes(18).toString("base64url");
  const passwordUpdate = await call("PUT", "/auth/v1/user", { token: elevated.access_token, body: { password: initialPassword } });
  requireCheck("Auth grava a senha do convite", passwordUpdate.ok);
  const recovery = await service("POST", "/auth/v1/admin/generate_link", { type: "recovery", email, redirect_to: host + "/auth/confirm" });
  const recoveryHash = recovery.data?.hashed_token ?? recovery.data?.properties?.hashed_token;
  const recovered = await confirmLink(recoveryHash ?? "", "recovery");
  requireCheck("link de recuperação abre a definição de senha", recovered.status === 303 && pathOf(recovered) === "/definir-senha");
  const verify = await follow("/definir-senha", cookieHeader(recovered));
  requireCheck("recuperação conserva o retorno ao pedir o código", pathOf(verify) === "/entrar/verificar?senha=1");
  const verifyPage = await follow(pathOf(verify), cookieHeader(recovered));
  check("desafio de recuperação oferece confirmar e continuar", verifyPage.status === 200 && (await verifyPage.text()).includes("Confirmar e continuar"));

  const remaining = (activationCounter + 1) * 30000 - Date.now();
  if (remaining >= 0) await new Promise(resolve => setTimeout(resolve, remaining + 400));
  const recoveredSession = await verifyQaMfa(call, await authSession(recovered), enrolled.data);
  const recoveredForm = await follow("/definir-senha", cookieFor(recoveredSession));
  requireCheck("recuperação volta ao formulário após o código", recoveredForm.status === 200 && /autocomplete="new-password"/i.test(await recoveredForm.text()));
  const newPassword = randomBytes(18).toString("base64url");
  const changed = await call("PUT", "/auth/v1/user", { token: recoveredSession.access_token, body: { password: newPassword } });
  requireCheck("Auth grava a nova senha da recuperação", changed.ok);
  const login = await call("POST", "/auth/v1/token?grant_type=password", { body: { email, password: newPassword } });
  check("nova senha permite autenticação", login.ok && login.data?.user?.id === userId);
} catch {
  check("execução sem exceção", false);
} finally {
  if (userId) check("encerrar vínculo sintético", (await service("PATCH", "/rest/v1/user_memberships?user_id=eq." + userId, { active: false })).ok);
  if (storeId) check("desativar loja sintética", (await service("PATCH", "/rest/v1/stores?id=eq." + storeId, { active: false })).ok);
  for (const { name, passed } of results) console.log((passed ? "OK   " : "FAIL ") + name);
  const passed = results.filter(item => item.passed).length;
  console.log(passed + "/" + results.length + " ok");
  if (passed !== results.length) process.exitCode = 1;
}
