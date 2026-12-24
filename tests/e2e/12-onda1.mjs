// Wave 1: operator/store insights, goals, partner stores, new customer pages and documents, store list
// filters, TV panel and collection letter. QA data only (removed by cleanup.sql); the customer part uses
// a session of a QA customer created here (no message is sent) and logs out at the end.
import { createHash, randomBytes } from "node:crypto";
import { createQaCustomer } from "./_qa-customer.mjs";
import { enrollQaMfa } from "./_operator-mfa.mjs";
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL,
  ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  SECRET = process.env.SUPABASE_SECRET_KEY;
const STORE_HOST = `https://${process.env.STORE_HOST}`,
  ADMIN_HOST = `https://${process.env.ADMIN_HOST}`;
const tag = Date.now().toString(36);
const results = [];
let failures = 0;
const check = (n, ok, d = "") => {
  results.push(`${ok ? "OK  " : "FAIL"} ${n}${d && !ok ? ` — ${d}` : ""}`);
  if (!ok) failures++;
};
async function call(method, path, { token, key = ANON, body, headers = {} } = {}) {
  const r = await fetch(`${URL_}${path}`, {
    method,
    headers: {
      apikey: key,
      Authorization: `Bearer ${token ?? key}`,
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const t = await r.text();
  let data = null;
  try {
    data = t ? JSON.parse(t) : null;
  } catch {
    data = t;
  }
  return { status: r.status, ok: r.ok, data };
}
const service = (m, p, b, h) => call(m, p, { key: SECRET, token: SECRET, body: b, headers: h });
const rpc = (s, n, a) => call("POST", `/rest/v1/rpc/${n}`, { token: s.access_token, body: a });
async function makeUser(label) {
  const email = `qa-${label}-${tag}@example.com`,
    password = randomBytes(18).toString("base64url");
  const c = await service("POST", "/auth/v1/admin/users", { email, password, email_confirm: true });
  const l = await call("POST", "/auth/v1/token?grant_type=password", { body: { email, password } });
  return { id: c.data.id, session: l.data };
}
async function makeOperator(label, role) {
  const u = await makeUser(label);
  await service(
    "POST",
    "/rest/v1/user_memberships",
    { user_id: u.id, role: "operator", operator_role: role, active: true },
    { Prefer: "return=minimal" },
  );
  u.session = await enrollQaMfa(call, u.session);
  return u;
}
const cookie = (s) => {
  const n = `sb-${new URL(URL_).hostname.split(".")[0]}-auth-token`;
  const v = `base64-${Buffer.from(JSON.stringify(s)).toString("base64url")}`;
  return v
    .match(/.{1,3180}/g)
    .map((x, i, a) => (a.length === 1 ? `${n}=${x}` : `${n}.${i}=${x}`))
    .join("; ");
};
// A full CPF/CNPJ (or 11-digit number) in a search answers 307 to the sealed reference: follow that one hop.
const okPage = async (host, path, headers) => {
  let r = await fetch(`${host}${path}`, { headers, redirect: "manual" });
  const sealed = r.headers.get("location") ?? "";
  if (r.status === 307 && /[?&]ref=/.test(sealed)) r = await fetch(new URL(sealed, host), { headers, redirect: "manual" });
  const text = r.status === 200 ? await r.text() : "";
  return r.status === 200 && !text.includes("Não foi possível carregar esta tela") && !/http-equiv="refresh"/.test(text);
};

console.log("\n## Onda 1 de melhorias");
try {
  const admin = await makeOperator("admin12", "admin");
  const A = admin.session;
  const storeId = (await rpc(A, "create_store", { p_name: `Loja Teste QA ${tag}`, p_slug: `loja-teste-qa-${tag}` })).data;
  const owner = await makeUser("dono12"),
    staff = await makeUser("func12");
  await rpc(A, "assign_store_membership", { p_user_id: owner.id, p_store_id: storeId, p_role: "store_admin" });
  owner.session = await enrollQaMfa(call, owner.session);
  await rpc(A, "assign_store_membership", { p_user_id: staff.id, p_store_id: storeId, p_role: "store_staff" });
  const S = owner.session,
    F = staff.session;

  check("indicadores do operador", typeof (await rpc(A, "operator_insights", { p_days: 30 })).data?.funnel === "object");
  check("loja não vê indicadores do operador", !(await rpc(S, "operator_insights", { p_days: 30 })).ok);
  check("indicadores da loja", typeof (await rpc(F, "store_insights", { p_days: 30 })).data?.avg_ticket_cents === "number");
  const month = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date()).slice(0, 7) + "-01";
  check(
    "responsável define meta",
    (
      await call("POST", "/rest/v1/store_goals", {
        token: S.access_token,
        body: { store_id: storeId, month, target_cents: 500000, created_by: owner.id },
      })
    ).ok,
  );
  check(
    "funcionário não define meta",
    !(
      await call("POST", "/rest/v1/store_goals", {
        token: F.access_token,
        body: { store_id: storeId, month, user_id: staff.id, target_cents: 1000, created_by: staff.id },
      })
    ).ok,
  );
  check(
    "meta aparece nos indicadores",
    ((await rpc(S, "store_insights", { p_days: 30 })).data?.goals ?? []).some((goal) => Number(goal.target_cents) === 500000),
  );
  const partners = (await call("POST", "/rest/v1/rpc/public_partner_stores", { body: {} })).data ?? [];
  check(
    "lojas parceiras públicas sem lojas de teste",
    Array.isArray(partners) && !partners.some((row) => row.slug?.startsWith("loja-teste-qa-")),
  );
  check("aviso de aprovação vencendo (serviço)", (await service("POST", "/rest/v1/rpc/notify_expiring_approvals", {})).ok);

  for (const path of [
    "/loja/solicitacoes?quem=eu&ordem=valor",
    "/loja/solicitacoes?q=11999990000",
    "/loja/clientes?filtro=aniversario",
    "/loja/clientes?filtro=inativos",
    "/loja/desempenho",
    "/loja/relatorios?dias=90",
    "/loja",
  ]) {
    check(`página ${path}`, await okPage(STORE_HOST, path, { cookie: cookie(path === "/loja/desempenho" ? S : F) }));
  }
  for (const path of ["/operador/indicadores", "/operador/indicadores?periodo=7", "/operador/cobranca-hoje"])
    check(`página ${path}`, await okPage(ADMIN_HOST, path, { cookie: cookie(A) }));
  const letter = await fetch(`${ADMIN_HOST}/operador/cobranca/carta?venda=00000000-0000-0000-0000-000000000000`, {
    headers: { cookie: cookie(A) },
  });
  check("carta de venda inexistente recusada", letter.status === 404 || letter.status === 409, `HTTP ${letter.status}`);
  check(
    "loja não gera carta",
    (await fetch(`${ADMIN_HOST}/operador/cobranca/carta?venda=00000000-0000-0000-0000-000000000000`, { headers: { cookie: cookie(S) } }))
      .status === 403,
  );

  // Customer app (QA customer with a sale: first installment paid, the others open)
  const CPF = (await createQaCustomer("12")).cpf;
  const contacts = await service("POST", "/rest/v1/rpc/customer_login_contacts", { p_cpf: CPF });
  if (Array.isArray(contacts.data) && contacts.data.length) {
    // Session created directly by the service (the code login has an hourly limit; test 08 covers it).
    const token = randomBytes(32).toString("base64url");
    await service(
      "POST",
      "/rest/v1/customer_sessions",
      {
        cpf: CPF,
        token_hash: createHash("sha256").update(token).digest("hex"),
        user_agent: "qa",
        expires_at: new Date(Date.now() + 3600_000).toISOString(),
      },
      { Prefer: "return=minimal" },
    );
    const headers = { cookie: `__Host-cmp_cliente=${token}` };
    for (const path of ["/cliente/mais", "/cliente/documentos", "/cliente/ajuda", "/cliente/financas", "/cliente/lojas", "/cliente/inicio"])
      check(`app do cliente ${path}`, await okPage(STORE_HOST, path, headers));
    const ics = await fetch(`${STORE_HOST}/api/cliente/calendario`, { headers });
    check("calendário .ics", ics.ok && (await ics.text()).startsWith("BEGIN:VCALENDAR"));
    const year = new Date().getFullYear();
    const statement = await fetch(`${STORE_HOST}/api/cliente/documento?tipo=extrato&ano=${year}`, { headers });
    check("extrato anual em PDF", statement.ok && (statement.headers.get("content-type") ?? "").includes("pdf"));
    const overview = (await call("POST", "/rest/v1/rpc/customer_overview", { body: { p_token: token } })).data;
    const paid = overview?.purchases?.flatMap((purchase) =>
      purchase.installments.filter((item) => item.status === "paid").map((item) => [purchase.sale_id, item.number]),
    )?.[0];
    if (paid) {
      const receipt = await fetch(`${STORE_HOST}/api/cliente/documento?tipo=recibo&compra=${paid[0]}&parcela=${paid[1]}`, { headers });
      check("recibo de parcela paga em PDF", receipt.ok && (receipt.headers.get("content-type") ?? "").includes("pdf"));
    }
    const unpaid = overview?.purchases?.[0];
    if (unpaid)
      check(
        "quitação só com tudo pago",
        (await fetch(`${STORE_HOST}/api/cliente/documento?tipo=quitacao&compra=${unpaid.sale_id}`, { headers })).status === 409,
      );
    check("documentos exigem sessão", (await fetch(`${STORE_HOST}/api/cliente/documento?tipo=extrato&ano=${year}`)).status === 401);
    check(
      "pedido com assunto novo inválido continua recusado",
      (
        await call("POST", "/rest/v1/rpc/customer_create_request", {
          body: { p_token: token, p_kind: "inexistente", p_sale_id: null, p_message: "teste" },
        })
      ).data === "invalid",
    );
    await call("POST", "/rest/v1/rpc/customer_logout", { body: { p_token: token } });
  } else check("cliente QA disponível", false);
} catch (error) {
  check("execução", false, error instanceof Error ? error.message : String(error));
}
console.log(results.join("\n"));
console.log(`\n${results.length - failures}/${results.length} ok`);
