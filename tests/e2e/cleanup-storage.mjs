// Removes the storage objects of every QA store (slug loja-teste-qa-*) through the Storage API (recursive).
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, SECRET = process.env.SUPABASE_SECRET_KEY;
const h = { apikey: SECRET, Authorization: `Bearer ${SECRET}`, "Content-Type": "application/json" };
const list = async (prefix) => (await (await fetch(`${URL_}/storage/v1/object/list/application-documents`, { method: "POST", headers: h, body: JSON.stringify({ prefix, limit: 1000 }) })).json());
async function collect(prefix, depth, names) {
  for (const entry of await list(prefix)) {
    const path = `${prefix}/${entry.name}`;
    if (entry.id) names.push(path); else if (depth < 4) await collect(path, depth + 1, names);
  }
}
const stores = await (await fetch(`${URL_}/rest/v1/stores?slug=like.loja-teste-qa-*&select=id`, { headers: h })).json();
let removed = 0;
for (const { id } of stores) {
  const names = [];
  await collect(id, 1, names);
  for (let index = 0; index < names.length; index += 100) {
    const r = await fetch(`${URL_}/storage/v1/object/application-documents`, { method: "DELETE", headers: h, body: JSON.stringify({ prefixes: names.slice(index, index + 100) }) });
    if (r.ok) removed += names.slice(index, index + 100).length;
  }
}
console.log(`lojas de teste: ${stores.length}, arquivos removidos: ${removed}`);
