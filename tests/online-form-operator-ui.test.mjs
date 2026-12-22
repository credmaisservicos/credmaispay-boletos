import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("online form conversion is complete, triggered by upload and backfilled", () => {
  const migration = read("supabase/migrations/202612220558_online_form_application_conversion.sql");
  assert.match(migration, /create or replace function public\.convert_pre_application[\s\S]*security definer/i);
  assert.match(migration, /create or replace function public\.register_upload_session_file[\s\S]*convert_pre_application\(v_pre\)/i);
  assert.match(migration, /where p\.application_id is null[\s\S]*perform public\.convert_pre_application/i);
  assert.match(migration, /origin\)\s*values[\s\S]*'online_form'/i);
  assert.match(migration, /application_documents[\s\S]*v_file\.object_path/i);
});

test("operator and store screens distinguish converted and incomplete forms", () => {
  const queue = read("src/app/operador/fila/page.tsx");
  const operatorForms = read("src/app/operador/fichas/page.tsx").replace(/\s+/g, " ");
  const storeForms = read("src/app/loja/fichas/page.tsx");
  assert.match(queue, /Ficha online · termos estimados/);
  assert.match(queue, /valor a definir com a loja/);
  assert.match(operatorForms, /\.in\("status", \["new", "opened"\]\)/);
  assert.match(operatorForms, /documentos\. Quando a documentação fica completa, a ficha é enviada automaticamente/);
  assert.match(storeForms, /application_id/);
  assert.match(storeForms, /Enviada para análise da CredCompras/);
});
