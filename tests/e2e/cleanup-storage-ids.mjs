// Remove os objetos de storage SOMENTE das lojas desta execução (QA_STORE_IDS=uuid,uuid), pela API de Storage.
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, SECRET = process.env.SUPABASE_SECRET_KEY;
const ids = (process.env.QA_STORE_IDS ?? "").split(",").filter((id) => /^[0-9a-f-]{36}$/.test(id));
if (!ids.length) throw new Error("QA_STORE_IDS vazio");
const h = { apikey: SECRET, Authorization: `Bearer ${SECRET}`, "Content-Type": "application/json" };
const list = async (bucket, prefix) => (await (await fetch(`${URL_}/storage/v1/object/list/${bucket}`, { method: "POST", headers: h, body: JSON.stringify({ prefix, limit: 1000 }) })).json());
async function collect(bucket, prefix, depth, names) {
  for (const entry of await list(bucket, prefix)) {
    const path = `${prefix}/${entry.name}`;
    if (entry.id) names.push(path); else if (depth < 4) await collect(bucket, path, depth + 1, names);
  }
}
let removed = 0, found = 0;
for (const id of ids) for (const bucket of ["application-documents", "counter-signatures", "product-photos"]) {
  const names = [];
  await collect(bucket, id, 1, names);
  found += names.length;
  for (let index = 0; index < names.length; index += 100) {
    const r = await fetch(`${URL_}/storage/v1/object/${bucket}`, { method: "DELETE", headers: h, body: JSON.stringify({ prefixes: names.slice(index, index + 100) }) });
    if (r.ok) removed += names.slice(index, index + 100).length;
  }
}
console.log(`lojas: ${ids.length}, objetos encontrados: ${found}, removidos: ${removed}`);
