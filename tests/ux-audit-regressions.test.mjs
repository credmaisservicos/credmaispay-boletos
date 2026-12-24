import assert from "node:assert/strict";
import test from "node:test";
import { readSource, routeSource } from "./_source.mjs";

const read = (path) => readSource(new URL(`../${path}`, import.meta.url));
const luminance = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [.2126, .7152, .0722][i], 0);
const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + .05) / (lo + .05); };

test("dark theme and operator shell retain readable status colors and responsive queue layout", () => {
  const globals = read("src/app/globals.css");
  const tokens = read("src/styles/tokens.css");
  const dark = tokens.slice(tokens.indexOf('html[data-theme="dark"]:root')).split("}")[0];
  const token = name => dark.match(new RegExp(`--${name}: (#[0-9a-f]{6})`))[1];
  for (const [text, fill] of [["warn", "warn-soft"], ["good", "good-soft"], ["bad", "bad-soft"], ["ink", "surface"]]) assert.ok(contrast(token(text), token(fill)) >= 4.5, `${text} on ${fill}`);
  assert.match(globals, /\.skip-link \{[^}]*background: var\(--ink[^}]*color: var\(--surface/);
  const admin = read("src/styles/operator-admin-v2.css");
  assert.match(admin, /\.a2-badge\.is-warning \{ color: #[0-9a-f]{6}; background: #[0-9a-f]{6};/);
  assert.ok(contrast("#795300", "#fff3d9") >= 4.5);
  assert.match(read("src/styles/erp.css"), /\.a2-workspace\.has-filters\.has-aside \{ grid-template-columns: 220px minmax\(0, 1fr\) 290px; \}/);
});
test("UnitGuard never releases a page of another unit: only a matching unit unblocks it, a failure offers retry or choice", () => {
  const guard = read("src/components/store/unit-guard.tsx");
  assert.doesNotMatch(guard, /setReturning|tried\.current|give up/);
  assert.match(guard, /showModal\(\)/);
  assert.match(guard, /Tentar novamente/);
  assert.match(guard, /href="\/unidades"/);
  // The stuck timer only changes the dialog, it never calls the code that adopts the rendered unit.
  assert.match(guard, /setTimeout\(\(\) => setBlocked\("stuck"\), 5000\)/);
  assert.equal(guard.match(/rendered = unitId/g).length, 1);
});

test("units screens tell a failed query from an empty one and never invent the billing terms", () => {
  const list = read("src/app/unidades/page.tsx"), nova = read("src/app/unidades/nova/page.tsx"), fees = read("src/components/store/unit-fees.tsx");
  for (const name of ["unitsError", "requestsError", "settingsError"]) assert.match(list, new RegExp(name));
  assert.doesNotMatch(list + nova, /trial_days \?\? 0|const trial/);
  assert.match(fees, /if \(!settings\) return/);
  assert.match(nova, /const showForm = fees && \(!branch \|\| matrix\?\.pixLabel\)/);
  assert.match(nova, /\{showForm && <section [^>]*aria-label="Dados da nova unidade"><StoreRegistrationForm mode="unit"/);
  assert.match(nova, /branch \? client\.rpc\("matrix_branch_payout_preview"\) : null/);
});

test("Adicionar unidade follows the same rule as its destination", () => {
  const list = read("src/app/unidades/page.tsx"), nova = read("src/app/unidades/nova/page.tsx");
  assert.match(list, /canAddHere = !unit\.needsChoice && membership\.role === "store_admin"/);
  assert.match(nova, /if \(unit\.needsChoice\) redirect\("\/unidades\?erro=escolher"\)/);
  assert.match(nova, /membership\.role !== "store_admin"\) redirect\("\/unidades\?erro=responsavel"\)/);
  assert.match(read("src/app/actions/units.ts"), /context\.membership\.role !== "store_admin"/);
});

test("team of an extra unit lists linked people read only and the SQL is guarded", () => {
  const page = read("src/app/loja/equipe/page.tsx"), sql = read("supabase/migrations/202611130188_unit_linked_access.sql"), team = read("supabase/migrations/202611210226_primary_store_team_admin.sql");
  assert.match(page, /rpc\("unit_linked_access"/);
  assert.match(page, /\{canManageTeam && !isLinked && member\.role === "store_staff" && !self && <ModalAction label="Editar acesso"/);
  assert.match(page, /\{canManageTeam && !self && !isLinked && <ActionMenu/);
  assert.match(page, /eq\("store_id", storeId\).*eq\("role", "store_admin"\)/);
  assert.doesNotMatch(page, /Cada e-mail pode pertencer a uma única loja/);
  assert.match(sql, /private\.is_store_admin\(\)\) and p_store_id = \(select private\.current_store_id\(\)\)/);
  assert.match(sql, /revoke all on function public\.unit_linked_access\(uuid\) from public, anon/);
  assert.match(team, /private\.assert_primary_unit_admin\(\)/);
});

test("switching unit asks before leaving a filled request and only then writes the tab unit", () => {
  assert.match(read("src/components/store/unit-select-button.tsx"), /data-unit-switch/);
  const form = readSource("src/components/application-form.tsx");
  assert.match(form, /form\.matches\("\[data-unit-switch\]"\)/);
  assert.match(form, /document\.addEventListener\("submit", onSubmit, true\)/);
  assert.match(form, /event\.stopPropagation\(\)/);
});

test("copy button always shows the notice and the manual field when the clipboard fails", () => {
  const button = read("src/components/copy-button.tsx");
  assert.doesNotMatch(button, /fallback\b.*&& failed|fallback = false/);
  assert.match(button, /\{failed && <label className="copy-fallback" role="alert">/);
});

test("mute for one hour also covers the queue sound", () => {
  const queue = read("src/components/operator/queue-live.tsx");
  assert.match(queue, /cmp-mute-until/);
  assert.match(queue, /count > previous\.current && !muted\(\)/);
  assert.match(queue, /queue-sound/);
});

test("the queue shortcut needs Alt+Shift and ignores dialogs and fields", () => {
  const tools = read("src/components/shell/topbar-tools.tsx");
  assert.doesNotMatch(tools, /event\.key === "f"/);
  assert.match(tools, /event\.altKey && event\.shiftKey[^\n]*KeyF/);
  assert.match(tools, /dialog\[open\], \[role=dialog\], \[aria-modal=true\]/);
  assert.match(read("src/app/operador/fila/page.tsx"), /Alt\+Shift\+J/);
  assert.match(read("src/app/operador/fila/page.tsx"), /Alt\+Shift\+K/);
  assert.match(read("src/app/operador/ajuda/page.tsx"), /Alt\+Shift\+F — abrir a fila/);
});
test("credit worklist keeps applications and pending contracts in one safe projection", () => {
  const queue = read("src/app/operador/fila/page.tsx");
  const sql = read("supabase/sql-functions/public/operator_analysis_queue.sql");
  assert.match(sql, /distinct on \(sc\.sale_id\)/);
  assert.match(sql, /'contract'::text item_type/);
  assert.match(sql, /contract_stage/);
  assert.match(queue, /<th>Espera<\/th>/);
  assert.match(queue, /aria-label="Filtrar nesta fila"/);
  assert.match(queue, /row\.item_type === "contract" \? contractAction/);
  assert.match(queue, /Ver identidade/);
  assert.match(queue, /Ver envio/);
});

test("automatic approval page keeps the AI advisory role separate from fixed rules", () => {
  const settings = read("src/app/operador/configuracoes/aprovacao-automatica/page.tsx");
  const preview = read("src/app/operador/configuracoes/live-previews.tsx");
  assert.match(settings, /Aprova.{1,3}o autom.tica de casos f.ceis/);
  assert.match(settings, /parecer consultivo/);
  assert.match(settings, /decis.o humana/);
  assert.doesNotMatch(settings, /Aprova.{1,3}o autom.tica \(IA\)/);
  assert.match(preview, /Parecer consultivo da IA/);
  assert.match(preview, /n.o decide sozinho/);
});
test("signup moves focus to the step label and keeps the first-error focus", () => {
  const form = read("src/components/store-registration-form.tsx");
  assert.match(form, /<p ref=\{stepLabel\} tabIndex=\{-1\}>Passo \{stepIndex \+ 1\} de/);
  assert.match(form, /stepLabel\.current\?\.focus\(\{ preventScroll: true \}\)/);
  assert.match(form, /focusLater\(firstError\(errors\)\)/);
});

test("street wizard moves focus to the activated step without breaking scroll or keyboard order", () => {
  const form = read("src/app/rua/nova/field-form.tsx");
  assert.match(form, /const previousStep = useRef\(step\)/);
  assert.match(form, /if \(previousStep\.current === step\) return;[\s\S]*?previousStep\.current = step;[\s\S]*?stepHeading\.current\?\.focus\(\{ preventScroll: true \}\)/);
  assert.equal(form.match(/<legend ref=\{step === \d \? stepHeading : undefined\} tabIndex=\{-1\}>/g)?.length, 4);
  assert.match(form, /const reduceMotion = window\.matchMedia\("\(prefers-reduced-motion: reduce\)"\)\.matches;[\s\S]*?form\.scrollIntoView\(\{ block: "start", behavior: reduceMotion \? "auto" : "smooth" \}\)/);
});

test("registration fields in one row share the label height without a fixed height", () => {
  const css = read("src/app/globals.css");
  assert.match(css, /\.store-profile-form :is\(\.form-grid, \.form-grid-address\) > \.form-field \{ grid-template-rows: 1fr auto; \}/);
  assert.match(css, /> \.form-field > label \{ align-self: end; \}/);
});

test("operator application details expose one honest next action", () => {
  const card = read("src/components/store/next-step-card.tsx");
  const page = routeSource("src/app/operador/solicitacoes/[id]/page.tsx");
  const workflow = read("src/lib/workflow/operator-application.ts");
  assert.match(card, /from "next\/link"/);
  assert.match(card, /aria-current=\{step === next \? "step"/);
  assert.match(card, /Fluxo encerrado/);
  assert.match(page, /operatorApplicationWorkflow/);
  assert.match(page, /<NextStepCard\s+steps=\{operatorWorkflow\.steps\}/);
  assert.match(workflow, /Aguardar a loja concluir a venda/);
  assert.match(workflow, /Aguardar pagamento da entrada/);
  assert.match(workflow, /Acompanhar cobranças/);
});

test("remembered CPF removal focuses the new field and financial errors are announced", () => {
  const login = read("src/app/cliente/login-flow.tsx");
  const detail = routeSource("src/app/operador/solicitacoes/[id]/page.tsx");
  assert.match(login, /previousSaved\.current && !saved\) cpfInputRef\.current\?\.focus/);
  for (const code of ["cancelamento", "baixa", "boleto", "analise"]) {
    assert.match(detail, new RegExp(`erro === "${code}" && \\(?\\s*<div className="form-error[^>]*role="alert"`));
  }
});

test("bureau and identity flows explain their current step while waiting", () => {
  const bureau = read("src/components/bureau/consult-form.tsx");
  const identity = read("src/app/identidade/[token]/capture-form.tsx");
  assert.match(bureau, /bureau-next-step/);
  assert.match(bureau, /purposeReady/);
  assert.match(bureau, /Pronto para consultar/);
  assert.match(identity, /Etapas da conferência de identidade/);
  assert.match(identity, /Enviando as três fotos/);
  assert.match(identity, /Preparando as três fotos/);
  assert.match(identity, /Foto \$\{frame\} de \$\{FRAMES\}/);
  assert.match(identity, /role="status" aria-live="polite" aria-atomic="true"/);
  assert.match(identity, /disabled=\{busy\}/);
});

test("mobile demo exposes selected details and gives the store a direct new-proposal action", () => {
  const workspace = read("src/components/demo/crediario-workspace.tsx");
  const css = read("src/app/globals.css");
  const skin = read("src/styles/skin.css");
  assert.match(workspace, /aria-controls="demo-selected-details"/);
  assert.match(workspace, /scrollIntoView\(\{ block: "start", behavior: reduceMotion \? "auto" : "smooth" \}\)/);
  assert.match(workspace, /href="#demo-new-request"/);
  assert.match(css, /\.detail-panel\[id="demo-selected-details"\][^{]*\{[^}]*scroll-margin:/);
  assert.match(css, /\.demo-new-request \{[^}]*scroll-margin-top/);
  assert.match(css, /\.demo-mobile-action \{ display: inline-flex;/);
  assert.match(skin, /html:root \.page-content \.panel\.detail-panel \{[^}]*background: #141414; color: #f6f7f8;/);
});

test("operator queue keeps results wide and stacks controls at narrower widths", () => {
  const page = read("src/app/operador/fila/page.tsx"), css = read("src/styles/operator-admin-v2.css"), erp = read("src/styles/erp.css");
  // ERP work area: filters on the left, the results wide in the middle, summary and controls on the right; one column below 1180 px.
  assert.ok(page.indexOf("<AdminWorkspace filters=") < page.indexOf("a2-queue-results"));
  assert.match(erp, /@media \(max-width: 1180px\) \{ \.a2-workspace\.has-filters, \.a2-workspace\.has-filters\.has-aside, \.a2-workspace\.has-aside \{ grid-template-columns: minmax\(0, 1fr\); \}/);
});
test("side navigation groups cannot grow past the rail: their grid track is minmax(0, 1fr), so long labels ellipsize", () => {
  assert.match(read("src/app/globals.css"), /\.sidebar-nav > \.grid \{ grid-template-columns: minmax\(0, 1fr\); \}/);
  assert.match(read("src/app/globals.css"), /\.rail-button > span \{ overflow: hidden; text-overflow: ellipsis; white-space: nowrap; \}/);
});
