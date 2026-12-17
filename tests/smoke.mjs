// Post-deploy smoke test (read-only: creates no data). Runs inside the app container:
//   docker exec -i crediario-boletos-app node --input-type=module - < tests/smoke.mjs
// Exit code 1 when any check fails.
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const STORE = `https://${process.env.STORE_HOST}`, ADMIN = `https://${process.env.ADMIN_HOST}`;
const results = []; let failures = 0;
const check = (name, ok, detail = "") => { results.push(`${ok ? "OK  " : "FAIL"} ${name}${!ok && detail ? ` — ${detail}` : ""}`); if (!ok) failures++; };
const get = (url, init) => fetch(url, { redirect: "manual", ...init });
const rpc = (name, body) => fetch(`${URL_}/rest/v1/rpc/${name}`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });

try {
  for (const [host, path] of [[STORE, "/entrar"], [ADMIN, "/entrar"]]) {
    const r = await get(`${host}${path}`);
    check(`${host}${path} responde`, r.status === 200, `HTTP ${r.status}`);
    check(`${host}${path} com cabeçalhos de segurança`, r.headers.get("x-content-type-options") === "nosniff");
  }
  for (const [host, path] of [[STORE, "/loja"], [ADMIN, "/operador/fila"], [ADMIN, "/operador/configuracoes"], [STORE, "/loja/solicitacoes"]]) {
    const r = await get(`${host}${path}`);
    check(`${path} exige login`, [302, 303, 307, 308].includes(r.status) || (r.status === 200 && /http-equiv="refresh"/.test(await r.text())), `HTTP ${r.status}`);
  }
  for (const route of ["notificacoes", "repasses", "saude"]) {
    const r = await get(`${ADMIN}/api/cron/${route}`, { method: "POST" });
    check(`cron ${route} exige segredo`, r.status === 401, `HTTP ${r.status}`);
  }
  for (const path of ["/api/contratos/00000000-0000-0000-0000-000000000000", "/operador/vendas/exportar", "/loja/solicitacoes/exportar"]) {
    const r = await get(`${ADMIN}${path}`);
    check(`${path} recusa sem login`, [401, 403, 302, 307, 308].includes(r.status), `HTTP ${r.status}`);
  }
  const portal = await get(`${STORE}/c/${"A".repeat(43)}`);
  check("portal com link inválido responde sem erro", portal.status === 200 && (portal.headers.get("x-robots-tag") ?? "").includes("noindex"), `HTTP ${portal.status}`);
  const phone = await get(`${STORE}/enviar/${"A".repeat(44)}`);
  check("página do celular com QR inválido responde", phone.status === 200 && (await phone.text()).includes("venceu"), `HTTP ${phone.status}`);
  // A browser always sends Origin on POST; without it the proxy refuses the write before the route.
  const crossSite = await get(`${STORE}/api/enviar/${"A".repeat(44)}`, { method: "POST", body: new FormData() });
  check("envio sem origem do navegador é recusado", crossSite.status === 403, `HTTP ${crossSite.status}`);
  const upload = await get(`${STORE}/api/enviar/${"A".repeat(44)}`, { method: "POST", body: new FormData(), headers: { origin: STORE } });
  check("envio pelo celular recusa QR inválido", upload.status === 410, `HTTP ${upload.status}`);
  check("manifest do app", (await get(`${STORE}/manifest.webmanifest`)).status === 200);
  for (const path of ["/termos", "/privacidade"]) {
    const r = await get(`${STORE}${path}`);
    check(`página pública ${path}`, r.status === 200 && (await r.text()).includes("CredCompras"), `HTTP ${r.status}`);
  }
  check("portal_view nega token falso", (await (await rpc("portal_view", { p_token: "A".repeat(43) })).json()) === null);
  check("upload_session_info nega token falso", (await (await rpc("upload_session_info", { p_token: "A".repeat(44) })).json()) === null);
  const internal = await Promise.all(["customers", "applications", "sales", "installments", "store_payouts", "audit_events", "cpf_restrictions", "support_tickets", "upload_session_files", "customer_verifications", "platform_settings"]
    .map(async (table) => [table, await fetch(`${URL_}/rest/v1/${table}?select=*&limit=1`, { headers: { apikey: ANON, Authorization: `Bearer ${ANON}` } })]));
  for (const [table, response] of internal) {
    const body = response.ok ? await response.json() : [];
    check(`anônimo não lê ${table}`, !response.ok || (Array.isArray(body) && body.length === 0), `HTTP ${response.status}`);
  }
  for (const [name, args] of [
    ["register_store", { p_data: {} }],
    ["create_upload_session", {}],
    ["start_customer_verification", { p_application_id: null, p_channel: null, p_hint: null, p_code_hash: null, p_user_id: null }],
    ["claim_payment_receipts", { p_channels: ["email"], p_limit: 1 }],
    ["set_requested_documents", { p_application_id: null, p_types: [] }],
  ]) {
    const response = await rpc(name, args);
    check(`função ${name} existe e nega anônimo`, response.status !== 404 && !response.ok, `HTTP ${response.status}`);
  }
} catch (error) {
  check("execução", false, error instanceof Error ? error.message : String(error));
}
console.log(results.join("\n"));
console.log(`\n${results.length - failures}/${results.length} ok`);
process.exit(failures ? 1 : 0);
