import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import { documentTerm } from "./document-term.mjs";

export { documentTerm };

/**
 * Opaque, expiring reference to a CPF/CNPJ (or part of one) so the document never travels in a URL
 * (browser history, server logs, referrers). AES-256-GCM: the token hides the value and any change is rejected.
 * Server only: the key comes from SUPABASE_SECRET_KEY.
 */
export const DOCUMENT_REF_TTL_SECONDS = 12 * 3600;

// shortcut: without SUPABASE_SECRET_KEY (local preview) the key lives only in this process, so links die on restart.
const processKey = randomBytes(32);
const keyFor = (secret) => secret ? createHmac("sha256", secret).update("credmaispay-document-ref-v1").digest() : processKey;

/**
 * @param {string} value digits (or CNPJ letters), 3 to 14 characters
 * @param {{ now?: number, ttl?: number, secret?: string }} [options]
 * @returns {string | null}
 */
export function sealDocument(value, { now = Date.now(), ttl = DOCUMENT_REF_TTL_SECONDS, secret = process.env.SUPABASE_SECRET_KEY } = {}) {
  if (!/^[0-9A-Z]{3,14}$/.test(String(value ?? ""))) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFor(secret), iv);
  const body = Buffer.concat([cipher.update(`${Math.floor(now / 1000) + ttl}:${value}`, "utf8"), cipher.final()]);
  return Buffer.concat([iv, body, cipher.getAuthTag()]).toString("base64url");
}

/**
 * The document inside a valid, unexpired token; null otherwise (tampered, expired, other key, malformed).
 * @param {unknown} token
 * @param {{ now?: number, secret?: string }} [options]
 * @returns {string | null}
 */
export function openDocument(token, { now = Date.now(), secret = process.env.SUPABASE_SECRET_KEY } = {}) {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{50,80}$/.test(token)) return null;
  const raw = Buffer.from(token, "base64url");
  if (raw.length < 12 + 16 + 14) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", keyFor(secret), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(raw.length - 16));
    const plain = Buffer.concat([decipher.update(raw.subarray(12, raw.length - 16)), decipher.final()]).toString("utf8");
    const match = /^(\d{10}):([0-9A-Z]{3,14})$/.exec(plain);
    return match && Number(match[1]) > Math.floor(now / 1000) ? match[2] : null;
  } catch {
    return null;
  }
}

/**
 * Operator file of a CPF through an opaque reference.
 * @param {string | null | undefined} cpf
 * @param {string} [suffix] query string and/or #anchor
 */
export const cpfHref = (cpf, suffix = "") => `/operador/cpf/r/${sealDocument(String(cpf ?? "").replace(/\D/g, "")) ?? "invalido"}${suffix}`;

/** Per page, the parameters that may carry a typed document and the parameter that receives the sealed reference. */
export const SEALED_PARAMS = {
  "/operador/busca": { q: "ref" },
  "/operador/atendimentos": { q: "ref" },
  "/operador/restricoes": { q: "ref" },
  "/operador/clientes": { q: "ref", ver: "ver" },
  "/operador/consultas": { documento: "ref" },
  "/operador/lgpd": { cpf: "ref" },
  "/operador/fila": { q: "ref" },
  "/operador/solicitacoes": { q: "ref" },
  "/operador/vendas": { q: "ref" },
  "/operador/pre-aprovados": { q: "ref" },
  "/operador/pendencias": { q: "ref" },
  "/loja/busca": { q: "ref" },
  "/loja/clientes": { q: "ref" },
  "/loja/cobrancas": { q: "ref" },
  "/loja/cobrancas/exportar": { q: "ref" },
  "/loja/repasses": { q: "ref" },
  "/loja/repasses/exportar": { q: "ref" },
  "/loja/repasses/ofx": { q: "ref" },
  "/loja/consultas": { documento: "ref" },
  "/loja/solicitacoes": { q: "ref" },
  "/loja/fichas": { q: "ref" },
};

const OPERATOR_STORE_PAGE = /^\/operador\/lojas\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * Sealing rules of a search page (SEALED_PARAMS, or a store file of the operator), null for any other path.
 * @param {string} pathname
 * @returns {Record<string, string> | null}
 */
export function sealedParams(pathname) {
  if (Object.hasOwn(SEALED_PARAMS, pathname)) return SEALED_PARAMS[/** @type {keyof typeof SEALED_PARAMS} */ (pathname)];
  return OPERATOR_STORE_PAGE.test(pathname) ? { q: "ref" } : null;
}

/**
 * Query of `pathname` with every full CPF/CNPJ moved into a sealed reference; null when nothing had to change.
 * @param {string} pathname
 * @param {URLSearchParams | string} search
 * @returns {string | null}
 */
export function sealQuery(pathname, search) {
  const rules = sealedParams(pathname);
  if (!rules) return null;
  const next = new URLSearchParams(search);
  let changed = false;
  for (const [key, target] of Object.entries(rules)) {
    const document = documentTerm(next.get(key));
    if (!document) continue;
    next.delete(key);
    next.set(target, sealDocument(document) ?? "");
    changed = true;
  }
  return changed ? next.toString() : null;
}

/**
 * Search of a page: the document inside a valid `ref` (and the same ref for its links), else the plain `key` text.
 * @param {Record<string, string | string[] | undefined>} params
 * @param {string} [key]
 * @param {number} [maxLength]
 * @returns {{ term: string, ref: string }}
 */
export function searchTerm(params, key = "q", maxLength = 100) {
  const ref = typeof params.ref === "string" ? params.ref : "";
  const document = openDocument(ref);
  if (document) return { term: document, ref };
  const value = params[key];
  return { term: typeof value === "string" ? value.trim().slice(0, maxLength) : "", ref: "" };
}
