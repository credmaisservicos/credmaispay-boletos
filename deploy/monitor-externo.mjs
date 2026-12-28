import { pathToFileURL } from "node:url";

const endpoints = [
  { name: "site", url: "https://credcompras.com/", kind: "site" },
  { name: "operador-novo", url: "https://admin.credcompras.com/entrar", kind: "login" },
  { name: "loja-nova", url: "https://loja.credcompras.com/entrar", kind: "login" },
  { name: "cliente-novo", url: "https://cliente.credcompras.com/cliente", kind: "login" },
  { name: "api-parceiros", url: "https://api.credcompras.com/api/v1/openapi.json", kind: "openapi" },
  { name: "supabase-novo", url: "https://api.credcompras.com/rest/v1/", kind: "api" },
  { name: "operador", url: "https://adminboletos.sejacredmais.com/entrar", kind: "login" },
  { name: "loja", url: "https://crediario.sejacredmais.com/entrar", kind: "login" },
  { name: "cliente-alias", url: "https://crediario.sejacredmais.com/cliente", kind: "login" },
  { name: "api", url: "https://api.sejacredmais.com/rest/v1/", kind: "api" },
  { name: "prontidao", url: "https://admin.credcompras.com/api/ready", kind: "ready" },
];

async function checkEndpoint({ name, url, kind }, mode, fetcher) {
  try {
    const response = await fetcher(url, { redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(8_000) });
    if (kind === "api") {
      await response.body?.cancel();
      return { name, http: response.status, status: response.status === 401 ? "available" : "failed" };
    }
    const body = await response.text();
    const maintenance = response.status === 503 && body.includes("Sistema em atualização");
    if (mode === "maintenance" && maintenance) {
      return { name, http: response.status, status: kind === "ready" ? "not_observable" : "maintenance" };
    }
    const available = response.status === 200 && (
      kind === "ready" ? /^\s*\{\s*"ready"\s*:\s*true\s*\}\s*$/.test(body)
        : kind === "site" ? body.includes("<title>CredCompras | Crediário para sua loja</title>")
          : kind === "openapi" ? /"openapi"\s*:\s*"3\.1\.0"/.test(body)
            : mode === "live" && /<[a-z][^>]*\sclass="(?:[^"]*\s)?auth-page(?:\s[^"]*)?"/i.test(body)
    );
    return { name, http: response.status, status: available ? "available" : "failed" };
  } catch {
    return { name, http: null, status: "failed" };
  }
}

export async function checkAvailability(mode, fetcher = fetch) {
  if (mode !== "live" && mode !== "maintenance") throw new Error("Informe live ou maintenance");
  const checks = await Promise.all(endpoints.map((endpoint) => checkEndpoint(endpoint, mode, fetcher)));
  return { mode, status: checks.some((check) => check.status === "failed") ? "failed" : mode === "maintenance" ? "maintenance" : "healthy", checks };
}

export async function notifyAvailabilityFailure(report, { url, token, fetcher = fetch }) {
  if (report.status !== "failed") return false;
  const destination = URL.parse(url ?? "");
  if (destination?.protocol !== "https:" || destination.username || destination.password) {
    throw new Error("Configure um webhook HTTPS para o aviso de disponibilidade");
  }
  const response = await fetcher(destination, {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(8_000),
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
    body: JSON.stringify(report),
  }).catch(() => null);
  if (!response?.ok) throw new Error("O webhook não aceitou o aviso de disponibilidade");
  await response.body?.cancel();
  return true;
}

async function main() {
  const [mode, option, extra] = process.argv.slice(2);
  if (!["live", "maintenance"].includes(mode) || (option && option !== "--notify") || extra) {
    throw new Error("Uso: node deploy/monitor-externo.mjs live|maintenance [--notify]");
  }
  const report = await checkAvailability(mode);
  console.log(JSON.stringify(report));
  if (option === "--notify") {
    await notifyAvailabilityFailure(report, {
      url: process.env.CREDMAIS_HEALTH_ALERT_URL,
      token: process.env.CREDMAIS_HEALTH_ALERT_TOKEN,
    });
  }
  return report.status === "failed" ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then((code) => { process.exitCode = code; }).catch((error) => {
    console.error(error.message);
    process.exitCode = 2;
  });
}
