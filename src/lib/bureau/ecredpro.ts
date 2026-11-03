import "server-only";

/**
 * ecredpro credit-bureau API (https://cred-pro.com). Server only: the key comes from ECREDPRO_API_KEY and is never
 * logged or returned. Field names of the responses vary, so every reader below accepts the known variations.
 */
const BASE_URL = "https://cred-pro.com";

export class BureauError extends Error {
  /** code: http_<status>, saldo_insuficiente, limite_taxa, limite_concorrencia, network_error, invalid_response. */
  constructor(readonly code: string, readonly status: number, readonly retryAfterSeconds: number | null = null) {
    super(code);
  }
}

export const bureauKey = () => process.env.ECREDPRO_API_KEY || null;
export const bureauConfigured = () => Boolean(bureauKey());

async function request(path: string, init: { method?: "GET" | "POST"; body?: unknown; accept?: string } = {}) {
  const key = bureauKey();
  if (!key) throw new BureauError("not_configured", 0);
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method: init.method ?? "GET",
      headers: { Authorization: `Bearer ${key}`, Accept: init.accept ?? "application/json", ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(25_000),
      cache: "no-store",
    });
  } catch {
    throw new BureauError("network_error", 0);
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as Record<string, unknown> | null;
    const raw = payload?.erro ?? payload?.error ?? payload?.codigo ?? payload?.code;
    const code = typeof raw === "string" && /^[a-z_]{2,60}$/.test(raw) ? raw : response.status === 402 ? "saldo_insuficiente" : response.status === 429 ? "limite_taxa" : `http_${response.status}`;
    const retry = Number(response.headers.get("retry-after"));
    throw new BureauError(code, response.status, Number.isFinite(retry) && retry > 0 ? Math.min(retry, 600) : null);
  }
  return response;
}

const json = async (response: Response) => {
  const data = await response.json().catch(() => null);
  if (data === null || typeof data !== "object") throw new BureauError("invalid_response", response.status);
  return data as Record<string, unknown>;
};

/** Reais (0.3, "0,30", "R$ 1.800,00") or explicit cents to integer cents. NaN when unreadable. */
export function reaisToCents(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? Math.round(value * 100) : Number.NaN;
  if (typeof value !== "string") return Number.NaN;
  let text = value.trim().replace(/^R\$\s*/, "");
  if (text.includes(",")) text = text.replace(/\./g, "").replace(",", ".");
  return /^\d+(\.\d{1,2})?$/.test(text) ? Math.round(Number(text) * 100) : Number.NaN;
}

const pick = (row: Record<string, unknown>, keys: string[]) => keys.map((key) => row[key]).find((value) => value !== undefined && value !== null);

export type CatalogItem = { code: string; name: string; price_cents: number; documents: ("cpf" | "cnpj")[]; requires_cep: boolean };

/** Reads one catalog row whatever the field names (codigo/code, nome/name, preco/price, documento/documentos...). */
export function parseCatalogItem(row: Record<string, unknown>): CatalogItem | null {
  const code = String(pick(row, ["codigo", "code", "item", "id", "slug"]) ?? "").toLowerCase();
  if (!/^[a-z0-9_]{2,60}$/.test(code)) return null;
  const priceCents = (() => {
    const cents = pick(row, ["preco_centavos", "price_cents", "valor_centavos"]);
    if (typeof cents === "number" && Number.isInteger(cents) && cents >= 0) return cents;
    return reaisToCents(pick(row, ["preco", "preco_reais", "valor", "price", "custo"]));
  })();
  if (!Number.isSafeInteger(priceCents) || priceCents > 10_000_000) return null;
  const docsRaw = pick(row, ["documentos", "documento", "documento_aceito", "documentos_aceitos", "tipos_documento", "aceita", "documents", "document"]);
  const docsText = (Array.isArray(docsRaw) ? docsRaw.join(" ") : String(docsRaw ?? "")).toLowerCase();
  const documents = (["cpf", "cnpj"] as const).filter((doc) => docsText.includes(doc) || /ambos|todos|both|any/.test(docsText));
  const cep = pick(row, ["requer_cep", "exige_cep", "requires_cep", "cep_obrigatorio", "precisa_cep"]);
  const params = JSON.stringify(pick(row, ["parametros", "campos", "params"]) ?? "").toLowerCase();
  return {
    code,
    name: String(pick(row, ["nome", "name", "descricao", "titulo", "label"]) ?? code).slice(0, 160),
    price_cents: priceCents,
    documents: documents.length ? documents : ["cpf"],
    requires_cep: cep === true || cep === "sim" || params.includes("cep") || code === "renda_presumida",
  };
}

export async function listBureauItems() {
  const data = await json(await request("/v1/credito/itens"));
  const rows = (Array.isArray(data) ? data : pick(data, ["itens", "items", "data", "catalogo"])) as unknown;
  if (!Array.isArray(rows)) throw new BureauError("invalid_response", 200);
  return rows.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object").map(parseCatalogItem).filter((item): item is CatalogItem => item !== null);
}

export async function createBureauConsultation(input: { documento: string; itens: string[]; cep?: string | null }) {
  const data = await json(await request("/v1/credito", { method: "POST", body: { documento: input.documento, itens: input.itens, ...(input.cep ? { cep: input.cep } : {}) } }));
  const id = pick(data, ["consulta_id", "id"]);
  if (typeof id !== "string" && typeof id !== "number") throw new BureauError("invalid_response", 202);
  return { id: String(id), sandbox: data.sandbox === true };
}

export type ProviderResult = { item: string; erro: unknown; dados: unknown };
export type ProviderConsultation = { status: "processando" | "concluido" | "erro"; valorCents: number; resultados: ProviderResult[] };

export async function getBureauConsultation(id: string): Promise<ProviderConsultation> {
  const data = await json(await request(`/v1/credito/${encodeURIComponent(id)}`));
  const statusRaw = String(data.status ?? "").toLowerCase();
  const status = statusRaw === "concluido" || statusRaw === "concluída" || statusRaw === "concluida" ? "concluido" : statusRaw === "erro" || statusRaw === "falha" ? "erro" : "processando";
  const rows = Array.isArray(data.resultados) ? data.resultados : Array.isArray(data.results) ? data.results : [];
  const resultados = rows.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object").map((row) => ({
    item: String(pick(row, ["item", "codigo", "code"]) ?? "").toLowerCase(),
    erro: pick(row, ["erro", "error"]) ?? null,
    dados: pick(row, ["dados", "data", "resultado"]) ?? null,
  }));
  return { status, valorCents: reaisToCents(data.valor_cobrado), resultados };
}

/** Provider PDF as a stream (the caller checked that the session owns the consultation). */
export async function getBureauPdf(id: string) {
  return request(`/v1/credito/${encodeURIComponent(id)}/pdf`, { accept: "application/pdf" });
}

// Self-check of the readers (dev only).
if (process.env.NODE_ENV !== "production") {
  const sample = parseCatalogItem({ codigo: "renda_presumida", nome: "Renda", preco: "1,80", documento: "CPF" });
  if (reaisToCents(0.3) !== 30 || reaisToCents("R$ 1.800,00") !== 180000 || reaisToCents("6.50") !== 650
    || sample?.price_cents !== 180 || !sample.requires_cep || sample.documents.join() !== "cpf"
    || parseCatalogItem({ code: "boavista", price: 5, documents: ["CPF", "CNPJ"] })?.documents.join() !== "cpf,cnpj") {
    throw new Error("ecredpro reader self-check failed");
  }
}
