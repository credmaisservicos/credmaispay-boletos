import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { loadTs } from "./_ts-module.mjs";
import { readSource } from "./_source.mjs";

const root = new URL("../", import.meta.url);
const read = path => readFileSync(new URL(path, root), "utf8");

test("signature table and Storage policies follow sale visibility and seller access", () => {
  const tableSql = read("supabase/migrations/202611210216_signature_attachment_rls.sql")
    .replace(/--.*$/gm, "").replace(/\s+/g, " ").toLowerCase();
  const storageSql = read("supabase/migrations/202611210223_signature_storage_branch_rls.sql")
    .replace(/--.*$/gm, "").replace(/\s+/g, " ").toLowerCase();
  const tableInsert = tableSql.match(/create policy sale_signatures_insert[\s\S]*?;/)?.[0] ?? "";
  const helper = storageSql.match(/create or replace function private\.unit_sale_signature_visible[\s\S]*?\$\$;/)?.[0] ?? "";
  const capability = storageSql.match(/create or replace function private\.unit_can[\s\S]*?\$\$;/)?.[0] ?? "";
  const storageInsert = storageSql.match(/create policy counter_signatures_insert[\s\S]*?;/)?.[0] ?? "";
  const storageRead = storageSql.match(/create policy counter_signatures_read[\s\S]*?;/)?.[0] ?? "";

  assert.match(tableSql, /drop policy if exists sale_signatures_read on public\.sale_signatures/);
  assert.match(tableSql, /create policy sale_signatures_read on public\.sale_signatures for select to authenticated using \(\(select private\.can_see_sale\(sale_id\)\)\)/);
  assert.match(tableInsert, /store_id = \(select private\.current_store_id\(\)\)/);
  assert.match(tableInsert, /created_by = \(select auth\.uid\(\)\)/);
  assert.match(tableInsert, /private\.store_can\('vender'\)/);
  assert.match(tableInsert, /private\.can_see_sale\(s\.id\)/);
  assert.match(tableInsert, /s\.status <> 'cancelled'/);
  assert.match(tableInsert, /object_path = store_id::text \|\| '\/' \|\| sale_id::text \|\| '\.png'/);

  assert.match(helper, /private\.unit_role\(p_store\)/);
  assert.match(helper, /from public\.sales s join public\.applications a on a\.id = s\.application_id and a\.store_id = s\.store_id/);
  assert.match(helper, /join public\.stores st on st\.id = s\.store_id/);
  assert.match(helper, /not st\.staff_sees_own_only or a\.created_by = \(select auth\.uid\(\)\)/);
  assert.match(helper, /s\.status <> 'cancelled'/);
  assert.doesNotMatch(helper, /private\.(?:current_store_id|store_can|can_see_sale)/);
  assert.match(storageInsert, /name ~ '\^\[0-9a-f\]\{8\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{12\}\/\[0-9a-f\]\{8\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{12\}\\.png\$'/);
  assert.match(storageInsert, /private\.unit_sale_signature_visible\(split_part\(name, '\/', 1\), split_part\(name, '\/', 2\)\)/);
  assert.match(capability, /staff_permissions ->> p_capability/);
  assert.match(capability, /when 'caixa' then p_capability <> 'vender'/);
  assert.match(storageInsert, /private\.unit_can\(split_part\(name, '\/', 1\), 'vender'\)/);
  assert.doesNotMatch(storageInsert, /private\.(?:current_store_id|store_can|can_see_sale|is_operator)/);
  assert.match(storageRead, /private\.unit_sale_signature_visible\(split_part\(name, '\/', 1\), split_part\(name, '\/', 2\)\)/);
  assert.match(storageRead, /private\.is_operator\(\)/);
  assert.doesNotMatch(storageRead, /private\.(?:current_store_id|store_can|can_see_sale)/);
});

test("signature evidence reads require the vender capability in table and Storage policies", () => {
  const tableSql = read("supabase/migrations/202611220234_signature_read_capability.sql");
  const storageSql = tableSql;
  const tableRead = tableSql.match(/create policy sale_signatures_read[\s\S]*?;/)?.[0] ?? "";
  const storageRead = storageSql.match(/create policy counter_signatures_read[\s\S]*?;/)?.[0] ?? "";
  assert.match(tableRead, /private\.store_can\('vender'\)/);
  assert.match(storageRead, /private\.unit_can\(split_part\(name, '\/', 1\), 'vender'\)/);
  assert.match(read("tests/db/signature-attachment-rls.sql"), /cashier without vender read another seller signature/);
  assert.match(read("tests/db/signature-attachment-rls.sql"), /branch cashier without vender read another unit seller counter signature/);
});

test("operator attachment route performs RLS read and audit before signing with admin Storage", () => {
  const route = read("src/app/api/operador/anexo/[id]/route.ts");
  const roleCheck = route.indexOf('context.membership.role !== "operator"');
  const rowRead = route.indexOf('context.client.from("customer_request_attachments")');
  const adminRead = route.indexOf('admin.from("customer_request_attachments")');
  const audit = route.indexOf('admin.from("audit_events").insert');
  const signedUrl = route.indexOf('storage.createSignedUrl');
  const download = route.indexOf('storage.download');

  assert.ok(roleCheck >= 0 && roleCheck < rowRead);
  assert.match(route, /!context\?\.membership\?\.active/);
  assert.ok(rowRead >= 0 && rowRead < adminRead && adminRead < audit);
  assert.ok(audit >= 0 && audit < signedUrl && audit < download);
  assert.doesNotMatch(route.slice(rowRead, adminRead), /select\("[^"]*object_path/);
  assert.match(route.slice(audit, signedUrl), /if \(auditError\) return/);
  assert.doesNotMatch(route, /context\.client\.storage\.from\("customer-attachments"\)/);
  assert.match(read("supabase/migrations/202611210216_signature_attachment_rls.sql"), /drop policy if exists customer_attachments_operator_read on storage\.objects/i);
});

test("an old attachment key stays on the server while its authorized operator receives the file", async () => {
  const calls = [];
  const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const requestId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const key = `00000000191/${id}.pdf`;
  const table = (data, label) => ({
    select() { calls.push(label); return this; },
    eq() { return this; },
    maybeSingle: async () => ({ data }),
  });
  const { GET } = loadTs("src/app/api/operador/anexo/[id]/route.ts", {
    "@/lib/auth/access": { getAccessContext: async () => ({
      user: { id: "synthetic-operator" },
      membership: { active: true, role: "operator" },
      client: { from: () => table({ request_id: requestId, storage_removed_at: null }, "session read") },
    }) },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({
      from: name => name === "customer_request_attachments"
        ? table({ object_path: key, mime_type: "application/pdf", storage_removed_at: null }, "private key read")
        : { insert: async () => { calls.push("audit"); return { error: null }; } },
      storage: { from: () => ({
        download: async value => { assert.equal(value, key); calls.push("download"); return { data: new Blob(["synthetic"]) }; },
        createSignedUrl: async () => assert.fail("old attachment paths must not appear in a redirect"),
      }) },
    }) },
  });
  const response = await GET(new Request("https://example.invalid/"), { params: Promise.resolve({ id }) });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("location"), null);
  assert.equal(response.headers.get("content-type"), "application/pdf");
  assert.equal(await response.text(), "synthetic");
  assert.deepEqual(calls, ["session read", "private key read", "audit", "download"]);
});

test("operator attachment route forwards the verified browser session to Go without following signed redirects", async () => {
  const previousFetch = globalThis.fetch;
  const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  let upstreamOptions;
  globalThis.fetch = async (url, options) => {
    assert.equal(String(url), `http://go-backend.internal:8080/api/operador/anexo/${id}`);
    upstreamOptions = options;
    return new Response(null, {
      status: 302,
      headers: {
        location: "https://storage.example.invalid/signed.pdf?token=synthetic",
        "cache-control": "no-store, private",
        "set-cookie": "private=must-not-forward",
      },
    });
  };
  try {
    const { GET } = loadTs("src/app/api/operador/anexo/[id]/route.ts", {
      "@/lib/auth/access": { getAccessContext: async () => ({
        membership: { active: true, role: "operator" },
        client: { auth: { getSession: async () => ({ data: { session: { access_token: "verified-session-token" } } }) } },
      }) },
      "@/lib/supabase/admin": { createSupabaseAdminClient: () => assert.fail("Go proxy must not fall back to the admin path after upstream success") },
    }, { GO_BACKEND_INTERNAL_URL: "http://go-backend.internal:8080" });
    const response = await GET(new Request("https://admin.example.invalid/", { signal: AbortSignal.timeout(5000) }), { params: Promise.resolve({ id }) });
    assert.equal(response.status, 302);
    assert.equal(response.headers.get("location"), "https://storage.example.invalid/signed.pdf?token=synthetic");
    assert.equal(response.headers.get("cache-control"), "no-store, private");
    assert.equal(response.headers.get("set-cookie"), null);
    assert.equal(upstreamOptions.headers.authorization, "Bearer verified-session-token");
    assert.equal(upstreamOptions.redirect, "manual");
    assert.equal(upstreamOptions.cache, "no-store");
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("SQL regression fixture covers staff visibility, operator access and private attachments", () => {
  const sql = read("tests/db/signature-attachment-rls.sql");
  for (const behavior of [
    "seller cannot read another seller's signature",
    "seller cannot insert another seller's signature",
    "seller cannot upload another seller's signature",
    "seller cannot sign a cancelled sale",
    "seller cannot add a signature row for a cancelled sale",
    "cashier cannot upload a counter signature",
    "branch seller uploads own signature without active-unit header",
    "branch seller cannot read own signature without active-unit header",
    "branch seller read another seller signature with no active-unit header",
    "branch seller cannot upload another seller's signature with no active-unit header",
    "branch seller cannot register signature without matching active unit",
    "branch seller registers signature after selecting matching active unit",
    "branch cashier without vender uploaded a counter signature",
    "authorized operator can read counter signatures across stores",
    "operator cannot upload counter signatures",
    "operator cannot directly read customer attachment",
    "customer attachments bucket must remain private",
  ]) assert.ok(sql.includes(behavior), `missing SQL regression: ${behavior}`);
});
