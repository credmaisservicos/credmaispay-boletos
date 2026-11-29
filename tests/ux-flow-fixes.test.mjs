import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const expectMatch = (source, pattern, message) => assert.ok(pattern.test(source), message);

test("settings draft stays recoverable when History API cannot cancel Back or Forward", () => {
  const source = read("src/components/operator/settings-form.tsx");
  const drafts = read("src/lib/operator/settings-drafts.ts");
  expectMatch(source, /navigation\.addEventListener\("navigate", onNavigate\)/, "cancel browser traversal where the Navigation API supports it");
  assert.doesNotMatch(source, /onPopState|history\.go\(/, "do not guess whether an uncancellable traversal was Back or Forward");
  expectMatch(source, /addEventListener\("beforeunload", beforeUnload\)/, "keep protecting full-document exits");
  expectMatch(source, /const saved = drafts\.get\(draftKey\)/, "offer the in-tab draft when the operator returns");
  expectMatch(source, /if \(saved && saved !== initial\.current\)/, "show recovery only when the saved form differs from current settings");
  expectMatch(drafts, /new Map<string, string>\(\)/, "keep the form draft alive across client-side history traversal");
});

test("a failed settings action restores the unsaved-change warning after submission settles", () => {
  const guard = read("src/components/operator/settings-form.tsx");
  expectMatch(guard, /const onActionSettled = \(\) => \{ submitting = false; \}/, "clear the temporary submit exemption when the server action finishes");
  expectMatch(guard, /addEventListener\("settings-action-settled", onActionSettled\)/, "listen for the submit button's settled state");
  expectMatch(guard, /removeEventListener\("settings-action-settled", onActionSettled\)/, "remove the observer with the settings layout");
  expectMatch(guard, /if \(pending\) \{ wasPending\.current = true; return; \}[\s\S]*?if \(!wasPending\.current\) return;[\s\S]*?dispatchEvent\(new Event\("settings-action-settled", \{ bubbles: true \}\)\)/, "notify the guard only after an actual pending server action settles");
});

test("store request search has one unique and associated label id", () => {
  const shell = read("src/components/shell/app-shell-client.tsx");
  const page = read("src/app/loja/solicitacoes/page.tsx");
  const occurrences = `${shell}\n${page}`.match(/id="store-search"/g) ?? [];
  assert.equal(occurrences.length, 1, "the shared topbar ID must occur only once");
  expectMatch(page, /<ListToolbar[^>]*label="Filtrar solicitações"[\s\S]*?search=\{\{ name: "q"/, "the request search lives in the shared filter bar, which labels its field");
  expectMatch(read("src/components/ui/list-toolbar.tsx"), /<label className="lt-search">[\s\S]*?screen-reader-only">Buscar<\/span>[\s\S]*?<input [^>]*type="search"/, "the shared search field carries its own label");
});

test("accepted contract completes digital carnet delivery and clears the QR prompt", () => {
  const source = read("src/app/loja/solicitacoes/[id]/venda/page.tsx");
  expectMatch(source, /status: sale\?\.status !== "active" \|\| !canReadContract \|\| contractError \|\| contract\?\.status === "cancelled" \? "unavailable" : accepted \? "done" : "pending"/, "mark the digital carnet available to authorized staff after acceptance, while guarding failed lookups and cancelled contracts");
  expectMatch(source, /accepted \? "Contrato aceito\. O cliente já pode ver os vencimentos no app/, "describe what the customer can see before a boleto is issued");
  expectMatch(source, /"Primeiro boleto emitido"[^\n]*firstBoletoReady/, "track boleto emission separately from contract acceptance");
  assert.equal(/Mostre os QR codes ao cliente/.test(source), false, "do not tell the operator to show QR codes after acceptance");
});

test("sale status distinguishes a failed contract lookup from a missing contract", () => {
  const source = read("src/app/loja/solicitacoes/[id]/venda/page.tsx");
  expectMatch(source, /data: contract, error: contractError/, "retain the contract lookup error instead of treating it as a missing row");
  expectMatch(source, /contractError &&[^\n]*Tentar novamente/, "show a manual retry when the contract query itself fails");
  expectMatch(source, /!contract && !contractError &&[^\n]*Pedir ajuda com o contrato/, "a missing immutable contract after sale confirmation needs support");
  expectMatch(source, /contract\?\.status === "pending"/, "keep following genuine pending acceptance");
});

test("closing the mobile drawer restores focus to the control that opened it", () => {
  const source = read("src/components/shell/app-shell-client.tsx");
  expectMatch(source, /useEffect\(\(\) => \{\s*if \(!menuOpen\) \{[\s\S]*?menuTriggerRef\.current\?\.focus\(\)/, "restore focus after React removes inert from the controls");
  expectMatch(source, /className="sidebar-overlay"[^\n]*onClick=\{closeMenu\}/, "use the focus-restoring close path for the overlay");
});

test("customer login moves focus to the next step and to errors", () => {
  const source = read("src/app/cliente/login-flow.tsx");
  expectMatch(source, /if \(message\) messageRef\.current\?\.focus\(\{ preventScroll: true \}\)/, "focus the visible error message");
  expectMatch(source, /step === "code"\) codeInputRef\.current\?\.focus\(\{ preventScroll: true \}\)/, "focus the code field after requesting a code");
  expectMatch(source, /step === "link"\) linkStatusRef\.current\?\.focus\(\{ preventScroll: true \}\)/, "announce the link-request result on the new screen");
  expectMatch(source, /else \(cpfInputRef\.current \?\? savedCpfRef\.current\)\?\.focus\(\{ preventScroll: true \}\)/, "return focus to the CPF field when changing back");
  expectMatch(source, /role="alert" ref=\{messageRef\} tabIndex=\{-1\}/, "make errors programmatically focusable");
});

test("staff login explains email confirmation and an authentication configuration failure", () => {
  const source = read("src/app/entrar/page.tsx");
  expectMatch(source, /email === "confirmado"/, "show the successful email-change callback");
  expectMatch(source, /configuracao:/, "explain a server-side Supabase configuration failure");
  expectMatch(read("src/app/entrar/login-form.tsx"), /spellCheck=\{false\}/, "avoid browser spell correction in the email field");
});

test("customer code recovery links to the public partner-store locator", () => {
  const source = read("src/app/cliente/login-flow.tsx");
  expectMatch(source, /perdeu o contato cadastrado[\s\S]*href="\/lojas"/, "offer a way to find the store that can verify the customer's identity");
  expectMatch(source, /unavailable:/, "distinguish a temporary service failure from an invalid code");
});

test("two-step login offers available channels and safely explains their destinations", () => {
  const page = read("src/app/entrar/verificar/page.tsx");
  const form = read("src/app/entrar/verificar/verify-form.tsx");
  expectMatch(page, /emailHint|maskEmail/, "pass only a masked e-mail destination");
  expectMatch(form, /emailHint/ , "offer email only when there is an email destination");
  expectMatch(form, /Celular cadastrado para verificação/, "describe the WhatsApp destination without relying on the account phone");
  assert.doesNotMatch(form, /autoFocus/, "do not open the mobile keyboard on arrival");
  expectMatch(form, /Sem acesso[\s\S]*?confirme sua identidade e redefina o 2FA/, "explain that recovery requires assisted identity verification");
});

test("PC install is reachable from login and supports the store and operator manifests", () => {
  const login = read("src/app/entrar/page.tsx");
  const install = read("src/app/instalar/page.tsx");
  const manifest = read("src/app/manifest.ts");
  expectMatch(login, /href="\/instalar"[^>]*>Instalar no PC/, "make the setup easy to find before login");
  expectMatch(install, /Google Chrome[\s\S]*Transmitir, salvar e compartilhar[\s\S]*Microsoft Edge[\s\S]*Mais ferramentas[\s\S]*Instalar este site como um aplicativo/, "provide explicit desktop steps for both supported browsers");
  expectMatch(install, /<InstallApp variant="card"/, "offer the browser install prompt when it is available");
  expectMatch(manifest, /sizes: "192x192"[\s\S]*sizes: "512x512"[\s\S]*purpose: "maskable"/, "include standard and maskable install icons");
});
