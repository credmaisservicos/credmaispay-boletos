const PREFIX = "credmaispay:field-queue:v1:";
const TTL = 48 * 60 * 60 * 1000;
const LIMIT = 15;
const encoder = new TextEncoder();
const hex = (bytes) => Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
const base64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const bytes = (value) => Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
const prefixFor = (agentId) => `${PREFIX}${agentId}:`;
const aad = (agentId, id, createdAt) => encoder.encode(`${PREFIX}${agentId}:${id}:${createdAt}`);

export class FieldQueueConflictError extends Error {}

const fields = [
  "store", "buyer_type", "buyer_cnpj", "buyer_legal_name", "buyer_address", "full_name", "cpf", "phone", "email",
  "birth_date", "postal_code", "address_line", "address_number", "address_complement", "neighborhood", "city",
  "state", "occupation", "monthly_income", "product", "amount", "consent", "submission_token",
];

export function fieldQueueValues(form) {
  return Object.fromEntries(fields.flatMap((name) => {
    const value = form.get(name);
    return typeof value === "string" ? [[name, value]] : [];
  }));
}

const decodeEnvelope = (raw, now) => {
  if (!raw || raw.length > 20_000) return null;
  const record = JSON.parse(raw);
  return record && Number.isSafeInteger(record.createdAt)
    && record.createdAt > now - TTL && /^[A-Fa-f0-9]{24}$/.test(record.iv)
    && typeof record.ciphertext === "string" && record.ciphertext.length <= 16_000 ? record : null;
};

/** Only ciphertext, timestamps and digests are persisted, including while a request is unconfirmed. */
export function listFieldQueue(storage, agentId, now = Date.now()) {
  const prefix = prefixFor(agentId);
  const entries = [];
  const discarded = [];
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (!key?.startsWith(prefix)) continue;
    const id = key.slice(prefix.length);
    try {
      const record = /^[a-f0-9]{64}$/.test(id) && decodeEnvelope(storage.getItem(key), now);
      if (record) entries.push({ id, createdAt: record.createdAt });
      else discarded.push(key);
    } catch { discarded.push(key); }
  }
  for (const key of discarded) storage.removeItem(key);
  return entries.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
}

const importKey = (key, usage) => {
  if (!/^[a-f0-9]{64}$/.test(key)) throw new Error("Invalid field queue key");
  return crypto.subtle.importKey("raw", Uint8Array.from(key.match(/../g), (pair) => Number.parseInt(pair, 16)), "AES-GCM", false, [usage]);
};

export async function saveFieldQueueEntry(storage, agentId, key, form, { replace = false, now = Date.now() } = {}) {
  const values = fieldQueueValues(form);
  if (values.consent !== "yes" || !/^[A-Za-z0-9_-]{43}$/.test(values.submission_token ?? "")) throw new Error("Incomplete field form");
  const id = hex(await crypto.subtle.digest("SHA-256", encoder.encode(values.submission_token)));
  const content = encoder.encode(JSON.stringify(values));
  if (content.length > 11_000) throw new Error("Oversized field form");
  const samePayload = async () => {
    const previous = await openFieldQueueEntry(storage, agentId, key, id, now);
    if (JSON.stringify(fieldQueueValues(previous)) !== JSON.stringify(values)) throw new FieldQueueConflictError();
    return id;
  };
  const write = async () => {
    const entries = listFieldQueue(storage, agentId, now);
    const existing = entries.find((entry) => entry.id === id);
    if (existing && !replace) return samePayload();
    if (!existing && entries.length >= LIMIT) return null;
    const storageKey = prefixFor(agentId) + id;
    const previous = storage.getItem(storageKey);
    const createdAt = existing?.createdAt ?? now;
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(agentId, id, createdAt) }, await importKey(key, "encrypt"), content);
    const latest = storage.getItem(storageKey);
    if (latest !== previous) {
      if (latest && !replace) return samePayload();
      throw new FieldQueueConflictError();
    }
    storage.setItem(storageKey, JSON.stringify({ createdAt, iv: hex(iv), ciphertext: base64(ciphertext) }));
    return id;
  };
  const locks = globalThis.navigator?.locks;
  return locks ? locks.request(prefixFor(agentId), write) : write();
}

export async function openFieldQueueEntry(storage, agentId, key, id, now = Date.now()) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw new Error("Invalid field queue entry");
  const record = decodeEnvelope(storage.getItem(prefixFor(agentId) + id), now);
  if (!record) throw new Error("Expired field queue entry");
  const iv = Uint8Array.from(record.iv.match(/../g), (pair) => Number.parseInt(pair, 16));
  const data = await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: aad(agentId, id, record.createdAt) }, await importKey(key, "decrypt"), bytes(record.ciphertext));
  const form = new FormData();
  for (const [name, value] of Object.entries(JSON.parse(new TextDecoder().decode(data)))) {
    if (fields.includes(name) && typeof value === "string") form.set(name, value);
  }
  return form;
}

export function removeFieldQueueEntry(storage, agentId, id) {
  if (/^[a-f0-9]{64}$/.test(id)) storage.removeItem(prefixFor(agentId) + id);
}
