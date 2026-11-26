// Marketing materials (upload by operator only, public file, segment targeting, deactivation) and the
// collection pages. QA data only, removed by cleanup.sql and cleanup-storage.mjs.
import { randomUUID, randomBytes } from "node:crypto";
import { enrollQaMfa } from "./_operator-mfa.mjs";
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const STORE_HOST = `https://${process.env.STORE_HOST}`, ADMIN_HOST = `https://${process.env.ADMIN_HOST}`;
const tag = Date.now().toString(36);
const results = []; let failures = 0;
const check = (n, ok, d = "") => { results.push(`${ok ? "OK  " : "FAIL"} ${n}${d && !ok ? ` — ${d}` : ""}`); if (!ok) failures++; };
async function call(method, path, { token, key = ANON, body, headers = {} } = {}) {
  const raw = body instanceof Uint8Array;
  const r = await fetch(`${URL_}${path}`, { method, headers: { apikey: key, Authorization: `Bearer ${token ?? key}`, ...(body !== undefined && !raw ? { "Content-Type": "application/json" } : {}), ...headers }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  const t = await r.text(); let data = null; try { data = t ? JSON.parse(t) : null; } catch { data = t; }
  return { status: r.status, ok: r.ok, data };
}
const service = (m, p, b, h) => call(m, p, { key: SECRET, token: SECRET, body: b, headers: h });
const rpc = (s, n, a) => call("POST", `/rest/v1/rpc/${n}`, { token: s.access_token, body: a });
const get = (s, p) => call("GET", `/rest/v1/${p}`, { token: s.access_token });
async function makeUser(label) {
  const email = `qa-${label}-${tag}@example.com`, password = randomBytes(18).toString("base64url");
  const c = await service("POST", "/auth/v1/admin/users", { email, password, email_confirm: true });
  const l = await call("POST", "/auth/v1/token?grant_type=password", { body: { email, password } });
  return { id: c.data.id, session: l.data };
}
async function makeOperator(label, role) {
  const u = await makeUser(label);
  await service("POST", "/rest/v1/user_memberships", { user_id: u.id, role: "operator", operator_role: role, active: true }, { Prefer: "return=minimal" });
  u.session = await enrollQaMfa(call, u.session);
  return u;
}
const cookie = (s) => { const n = `sb-${new URL(URL_).hostname.split(".")[0]}-auth-token`; const v = `base64-${Buffer.from(JSON.stringify(s)).toString("base64url")}`; return v.match(/.{1,3180}/g).map((x, i, a) => a.length === 1 ? `${n}=${x}` : `${n}.${i}=${x}`).join("; "); };
const png = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"));
const upload = (s, path) => call("POST", `/storage/v1/object/marketing-materials/${path}`, { token: s.access_token, body: png, headers: { "Content-Type": "image/png" } });

console.log("\n## Materiais de divulgação e cobrança");
try {
  const admin = await makeOperator("admin11", "admin");
  const A = admin.session;
  const storeId = (await rpc(A, "create_store", { p_name: `Loja Teste QA ${tag}`, p_slug: `loja-teste-qa-${tag}` })).data;
  const storeB = (await rpc(A, "create_store", { p_name: `Loja Teste QA B ${tag}`, p_slug: `loja-teste-qa-b-${tag}` })).data;
  await service("PATCH", `/rest/v1/stores?id=eq.${storeId}`, { segment: "otica" }, { Prefer: "return=minimal" });
  await service("PATCH", `/rest/v1/stores?id=eq.${storeB}`, { segment: "moveis" }, { Prefer: "return=minimal" });
  const owner = await makeUser("dono11"), ownerB = await makeUser("donob11");
  await rpc(A, "assign_store_membership", { p_user_id: owner.id, p_store_id: storeId, p_role: "store_admin" });
  owner.session = await enrollQaMfa(call, owner.session);
  await rpc(A, "assign_store_membership", { p_user_id: ownerB.id, p_store_id: storeB, p_role: "store_admin" });
  ownerB.session = await enrollQaMfa(call, ownerB.session);
  const S = owner.session, SB = ownerB.session;

  check("loja não envia material", !(await upload(S, `materiais/${randomUUID()}.png`)).ok);
  check("anônimo não envia material", !(await call("POST", `/storage/v1/object/marketing-materials/materiais/${randomUUID()}.png`, { body: png, headers: { "Content-Type": "image/png" } })).ok);
  const path = `materiais/${randomUUID()}.png`;
  check("operador envia o arquivo", (await upload(A, path)).ok);
  check("publicar exige arquivo existente", !(await rpc(A, "publish_marketing_material", { p_title: "Sem arquivo", p_description: null, p_kind: "banner", p_object_path: `materiais/${randomUUID()}.png`, p_mime: "image/png", p_size: 10, p_audience: "all", p_segment: null, p_starts_on: null, p_ends_on: null, p_caption: null })).ok);
  const id = (await rpc(A, "publish_marketing_material", { p_title: "Banner óticas QA", p_description: "Cole na vitrine", p_kind: "banner", p_object_path: path, p_mime: "image/png", p_size: png.length, p_audience: "segment", p_segment: "otica", p_starts_on: null, p_ends_on: null, p_caption: "Compre no carnê!" })).data;
  check("operador publica para um segmento", typeof id === "string");
  check("loja do segmento vê o material", ((await get(S, "marketing_materials?select=id")).data ?? []).some((row) => row.id === id));
  check("loja de outro segmento não vê", !((await get(SB, "marketing_materials?select=id")).data ?? []).some((row) => row.id === id));
  check("loja recebe aviso", ((await get(S, "user_notifications?select=id&event_type=eq.material.new")).data ?? []).length >= 1);
  const file = await fetch(`${URL_}/storage/v1/object/public/marketing-materials/${path}`);
  check("arquivo público abre", file.ok && (file.headers.get("content-type") ?? "").includes("image/png"));
  check("loja não altera material", ((await call("PATCH", `/rest/v1/marketing_materials?id=eq.${id}`, { token: S.access_token, body: { active: false }, headers: { Prefer: "return=representation" } })).data ?? []).length === 0);
  const future = `materiais/${randomUUID()}.png`;
  await upload(A, future);
  const futureId = (await rpc(A, "publish_marketing_material", { p_title: "Promo futura QA", p_description: null, p_kind: "promocao", p_object_path: future, p_mime: "image/png", p_size: png.length, p_audience: "all", p_segment: null, p_starts_on: "2099-01-01", p_ends_on: null, p_caption: null })).data;
  check("promoção futura ainda não aparece", !((await get(S, "marketing_materials?select=id")).data ?? []).some((row) => row.id === futureId));
  await call("PATCH", `/rest/v1/marketing_materials?id=eq.${id}`, { token: A.access_token, body: { active: false } });
  check("material desativado some da loja", !((await get(S, "marketing_materials?select=id")).data ?? []).some((row) => row.id === id));

  for (const [host, route, session] of [[ADMIN_HOST, "/operador/materiais", A], [STORE_HOST, "/loja/materiais", S], [ADMIN_HOST, "/operador/cobranca-hoje", A], [STORE_HOST, "/loja/divulgacao", S]]) {
    const r = await fetch(`${host}${route}`, { headers: { cookie: cookie(session) } });
    const text = await r.text();
    check(`página ${route}`, r.status === 200 && !text.includes("Não foi possível carregar esta tela") && !/http-equiv="refresh"/.test(text), `HTTP ${r.status}`);
  }
  const blocked = await fetch(`${ADMIN_HOST}/operador/materiais`, { headers: { cookie: cookie(S) }, redirect: "manual" });
  check("loja não abre a página do operador", blocked.status !== 200 || /http-equiv="refresh"/.test(await blocked.text()));
} catch (error) {
  check("execução", false, error instanceof Error ? error.message : String(error));
}
console.log(results.join("\n")); console.log(`\n${results.length - failures}/${results.length} ok`);
