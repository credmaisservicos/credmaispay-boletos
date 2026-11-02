// Invite link: opening it (mail scanners, previews, a second click) never spends the one-time token; "Continuar"
// does, and lands on the password screen; pressing it again in the same browser still works; elsewhere it fails cleanly.
// QA data only (cleanup.sql). The link is generated without sending e-mail.
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, SECRET = process.env.SUPABASE_SECRET_KEY, HOST = `https://${process.env.STORE_HOST}`;
const tag = Date.now().toString(36);
const results = []; let failures = 0;
const check = (n, ok, d = "") => { results.push(`${ok ? "OK  " : "FAIL"} ${n}${d && !ok ? ` — ${d}` : ""}`); if (!ok) failures++; };
const svc = async (m, p, b) => { const r = await fetch(`${URL_}${p}`, { method: m, headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}`, "Content-Type": "application/json", Prefer: "return=representation" }, body: b && JSON.stringify(b) }); return r.json().catch(() => null); };
const jarHeader = (jar) => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join("; ");
const keep = (jar, r) => { for (const c of r.headers.getSetCookie()) { const [kv] = c.split(";"); const [k, ...v] = kv.split("="); jar[k] = v.join("="); } };
const continueLink = (hash, jar) => fetch(`${HOST}/auth/confirm`, { method: "POST", redirect: "manual", headers: { origin: HOST, cookie: jarHeader(jar), "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token_hash: hash, type: "invite" }) });

console.log("\n## Convite");
try {
  const email = `qa-convite-${tag}@example.com`;
  const link = await svc("POST", "/auth/v1/admin/generate_link", { type: "invite", email, redirect_to: `${HOST}/auth/confirm` });
  const userId = link.id ?? link.user?.id, hash = link.hashed_token ?? link.properties?.hashed_token;
  const store = (await svc("POST", "/rest/v1/stores", { name: `Loja Teste QA ${tag}`, slug: `loja-teste-qa-${tag}` }))[0];
  await svc("POST", "/rest/v1/user_memberships", { user_id: userId, store_id: store.id, role: "store_admin", active: true });

  // A scanner opens the link twice: no token spent.
  for (const i of [1, 2]) {
    const r = await fetch(`${HOST}/auth/confirm?token_hash=${hash}&type=invite`, { redirect: "manual" });
    check(`abrir o link (${i}) leva ao botão continuar`, r.status === 307 && (r.headers.get("location") ?? "").includes("/auth/confirmar?token_hash="));
  }
  const landing = await fetch(`${HOST}/auth/confirmar?token_hash=${hash}&type=invite`);
  check("tela do convite com botão continuar", landing.status === 200 && (await landing.text()).includes("Aceitar o convite"));

  const jar = {};
  const first = await continueLink(hash, jar); keep(jar, first);
  check("continuar abre a criação de senha", first.status === 303 && (first.headers.get("location") ?? "").endsWith("/definir-senha"), `${first.status} ${first.headers.get("location")}`);
  const setPassword = await fetch(`${HOST}/definir-senha`, { headers: { cookie: jarHeader(jar) } });
  check("tela de senha aparece", setPassword.status === 200 && (await setPassword.text()).includes("Defina sua senha"));
  const again = await continueLink(hash, jar);
  check("segundo clique no mesmo navegador segue para a senha", again.status === 303 && (again.headers.get("location") ?? "").endsWith("/definir-senha"));
  const elsewhere = await continueLink(hash, {});
  check("link usado em outro aparelho mostra o erro", elsewhere.status === 303 && (elsewhere.headers.get("location") ?? "").includes("/auth/erro?motivo=convite"));
  const error = await fetch(`${HOST}/auth/erro?motivo=convite`);
  check("erro oferece novo link", (await error.text()).includes("Receber novo link"));
  const forged = await fetch(`${HOST}/auth/confirm`, { method: "POST", redirect: "manual", headers: { origin: "https://exemplo-malicioso.test", "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token_hash: hash, type: "invite" }) });
  check("envio de outro site recusado", (forged.headers.get("location") ?? "").includes("/auth/erro"));
} catch (error) {
  check("execução", false, error instanceof Error ? error.message : String(error));
}
console.log(results.join("\n")); console.log(`\n${results.length - failures}/${results.length} ok`);
