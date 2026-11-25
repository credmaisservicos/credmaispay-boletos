// Removes storage objects from QA stores used by the API and Asaas sandbox suites.
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, SECRET = process.env.SUPABASE_SECRET_KEY;
const h = { apikey: SECRET, Authorization: `Bearer ${SECRET}`, "Content-Type": "application/json" };
const list = async (bucket, prefix) => (await (await fetch(`${URL_}/storage/v1/object/list/${bucket}`, { method: "POST", headers: h, body: JSON.stringify({ prefix, limit: 1000 }) })).json());
async function collect(bucket, prefix, depth, names) {
  for (const entry of await list(bucket, prefix)) {
    const path = `${prefix}/${entry.name}`;
    if (entry.id) names.push(path); else if (depth < 4) await collect(bucket, path, depth + 1, names);
  }
}
const storesUrl = new URL(`${URL_}/rest/v1/stores`);
storesUrl.searchParams.set("or", "(slug.like.loja-teste-qa*,slug.like.loja-sandbox-asaas-*)");
storesUrl.searchParams.set("select", "id");
const stores = await (await fetch(storesUrl, { headers: h })).json();
let removed = 0;
for (const { id } of stores) for (const bucket of ["application-documents", "counter-signatures", "product-photos"]) {
  const names = [];
  await collect(bucket, id, 1, names);
  for (let index = 0; index < names.length; index += 100) {
    const r = await fetch(`${URL_}/storage/v1/object/${bucket}`, { method: "DELETE", headers: h, body: JSON.stringify({ prefixes: names.slice(index, index + 100) }) });
    if (r.ok) removed += names.slice(index, index + 100).length;
  }
}
// Marketing files published by QA operators.
const qaMaterials = await (await fetch(`${URL_}/rest/v1/marketing_materials?select=object_path,created_by`, { headers: h })).json();
const qaUsers = new Set(((await (await fetch(`${URL_}/auth/v1/admin/users?per_page=1000`, { headers: h })).json()).users ?? []).filter((user) => /^qa-.*@example\.com$/.test(user.email ?? "")).map((user) => user.id));
const materialPaths = (Array.isArray(qaMaterials) ? qaMaterials : []).filter((row) => qaUsers.has(row.created_by)).map((row) => row.object_path);
if (materialPaths.length) {
  const r = await fetch(`${URL_}/storage/v1/object/marketing-materials`, { method: "DELETE", headers: h, body: JSON.stringify({ prefixes: materialPaths }) });
  if (r.ok) removed += materialPaths.length;
}
console.log(`lojas de teste: ${stores.length}, arquivos removidos: ${removed}`);
