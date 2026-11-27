import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url));
const settings = "src/app/operador/configuracoes/contratos-loja";

test("the operator settings link to the two review PDFs", () => {
  const page = read(`${settings}/page.tsx`).toString();
  for (const [kind, filename] of [
    ["credmaispay-loja", "credmaispay-loja.pdf"],
    ["loja-cliente", "loja-cliente.pdf"],
  ]) {
    assert.ok(page.includes(`/minutas?contrato=${kind}`));
    assert.equal(read(`docs/contratos/minutas/${filename}`).subarray(0, 5).toString(), "%PDF-");
  }
});

test("review PDFs require an active administrator and do not enter the signing or release flow", () => {
  const route = read(`${settings}/minutas/route.ts`).toString();
  assert.match(route, /await getAccessContext\(\)/);
  assert.match(route, /!context\?\.membership\?\.active/);
  assert.match(route, /context\.membership\.role !== "operator"/);
  assert.match(route, /operatorCan\(context\.membership\.operator_role, "admin"\)/);
  assert.ok(route.indexOf("status: 403") < route.indexOf("await readFile("));
  assert.match(route, /"Cache-Control": "private, no-store"/);
  assert.doesNotMatch(route, /\.from\(|\.rpc\(|export async function POST/);
  const release = read("src/lib/contracts/store-terms-publication.ts").toString();
  assert.doesNotMatch(release, /credmaispay-loja\.pdf|loja-cliente\.pdf/);
});
