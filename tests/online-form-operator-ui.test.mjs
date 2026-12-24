import assert from "node:assert/strict";
import { test } from "node:test";
import { readSource } from "./_source.mjs";

const read = path => readSource(new URL(`../${path}`, import.meta.url));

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

test("completed intake shows a closed state and cannot be replaced through an old upload link", async () => {
  const { loadTs } = await import("./_ts-module.mjs");
  const { POST } = loadTs("src/app/api/enviar/[token]/route.ts", {
    "next/server": { NextResponse: Response },
    "@supabase/supabase-js": { createClient: () => ({ rpc: async () => ({ data: { session_id: "qa", files: [], closed: true } }) }) },
    "@/lib/supabase/env": { getPublicSupabaseConfig: () => ({ url: "https://example.invalid", publishableKey: "test" }) },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ storage: { from() { assert.fail("closed upload reached storage"); } } }) },
    "@/lib/http/bounded-body": { readBoundedFormData() { assert.fail("body read for closed upload"); } },
  });
  const reply = await POST(new Request("https://example.invalid/enviar"), { params: Promise.resolve({ token: "c".repeat(43) }) });
  assert.equal(reply.status, 409);
  assert.deepEqual(await reply.json(), { error: "closed" });
});

test("online upload names the exact months across the year boundary and closes the pickers after submission", async () => {
  const { loadTs } = await import("./_ts-module.mjs");
  const React = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { PhoneUploader } = loadTs("src/app/enviar/[token]/phone-uploader.tsx", {
    "react": React, "react/jsx-runtime": await import("react/jsx-runtime"), "lucide-react": await import("lucide-react"),
    "@/lib/uploads/phone-checklist": await import("../src/lib/uploads/phone-checklist.ts"),
    "@/lib/ui/dates": await import("../src/lib/ui/dates.ts"),
    "@/lib/ui/labels": await import("../src/lib/format.ts"),
    "@/lib/ui/image": {},
  });
  const render = (extra) => renderToStaticMarkup(React.createElement(PhoneUploader, {
    initial: [], statementReference: "2027-01-01", expiresAt: "2027-01-04T00:00:00Z", token: "test", ...extra,
  }));
  const html = render({ company: true });
  for (const m of ["dezembro de 2026", "novembro de 2026", "outubro de 2026"]) assert.ok(html.includes(m));
  assert.match(html, /poderes de representação/);
  assert.doesNotMatch(html, /Holerite/);
  const closed = render({ initiallyClosed: true });
  assert.match(closed, /envio desta ficha foi encerrado/);
  assert.doesNotMatch(closed, /type="file"/);
});

test("analysts see why an estimated offer still requires a person even with a favorable opinion", async () => {
  const { loadTs } = await import("./_ts-module.mjs");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createElement } = await import("react");
  const modules = { "react/jsx-runtime": await import("react/jsx-runtime"), "lucide-react": await import("lucide-react") };
  const { OperatorAiSummary } = loadTs("src/app/operador/analise/operator-ai-summary.tsx", modules);
  const { AiReviewCard } = loadTs("src/components/operator/ai-review-card.tsx", modules);
  const review = { recommendation: "approve", points: [], summary: "Parecer QA.", auto_result: "termos_estimados" };
  for (const component of [OperatorAiSummary, AiReviewCard]) {
    const html = renderToStaticMarkup(createElement(component, { review, prechecks: [], embedded: true }));
    assert.match(html, /condições estimadas e requer análise humana/);
  }
});
