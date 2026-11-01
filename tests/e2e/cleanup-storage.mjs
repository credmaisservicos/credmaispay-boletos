// Removes the storage objects of every QA store (slug loja-teste-qa-*) through the Storage API.
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, SECRET = process.env.SUPABASE_SECRET_KEY;
const h = { apikey: SECRET, Authorization: `Bearer ${SECRET}`, "Content-Type": "application/json" };
const stores = await (await fetch(`${URL_}/rest/v1/stores?slug=like.loja-teste-qa-*&select=id`, { headers: h })).json();
let removed = 0;
for (const { id } of stores) {
  const folders = await (await fetch(`${URL_}/storage/v1/object/list/application-documents`, { method: "POST", headers: h, body: JSON.stringify({ prefix: id, limit: 1000 }) })).json();
  const names = [];
  for (const folder of folders) {
    const files = await (await fetch(`${URL_}/storage/v1/object/list/application-documents`, { method: "POST", headers: h, body: JSON.stringify({ prefix: `${id}/${folder.name}`, limit: 1000 }) })).json();
    for (const file of files) names.push(`${id}/${folder.name}/${file.name}`);
  }
  if (names.length) {
    const r = await fetch(`${URL_}/storage/v1/object/application-documents`, { method: "DELETE", headers: h, body: JSON.stringify({ prefixes: names }) });
    if (r.ok) removed += names.length;
  }
}
console.log(`lojas de teste: ${stores.length}, arquivos removidos: ${removed}`);
