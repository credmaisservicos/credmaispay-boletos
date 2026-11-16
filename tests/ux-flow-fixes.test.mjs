import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const expectMatch = (source, pattern, message) => assert.ok(pattern.test(source), message);

test("settings draft stays recoverable when browser history navigation is unavailable", () => {
  const source = read("src/components/operator/settings-form.tsx");
  expectMatch(source, /addEventListener\("popstate", onPopState\)/, "register a fallback for browser history traversal");
  expectMatch(source, /if \(navigation\) navigation\.addEventListener\("navigate", onNavigate\);\s*else window\.addEventListener\("popstate", onPopState\)/, "use only the matching navigation API");
  expectMatch(source, /lastUrl\.pathname === currentUrl\.pathname && lastUrl\.search === currentUrl\.search/, "ignore hash-only history changes");
  expectMatch(source, /history\.go\(1\)/, "return to the current entry when the operator stays");
  expectMatch(source, /if \(restoringHistory\) \{ restoringHistory = false; return; \}/, "avoid prompting again when restoring the current entry");
  expectMatch(source, /dirtyForms\(\)\.length/, "protect only while a settings form is dirty");
});

test("store request search has one unique and associated label id", () => {
  const shell = read("src/components/app-shell.tsx");
  const page = read("src/app/loja/solicitacoes/page.tsx");
  const occurrences = `${shell}\n${page}`.match(/id="store-search"/g) ?? [];
  assert.equal(occurrences.length, 1, "the shared topbar ID must occur only once");
  expectMatch(page, /htmlFor="application-search"[^\n]*id="application-search"/, "associate the request search label with its unique field");
});

test("accepted contract completes digital carnet delivery and clears the QR prompt", () => {
  const source = read("src/app/loja/solicitacoes/[id]/venda/page.tsx");
  expectMatch(source, /status: sale\?\.status !== "active" \|\| contract\?\.status === "cancelled" \? "unavailable" : accepted \? "done" : "pending"/, "mark the digital carnet available after an active contract is accepted regardless of entry payment, but not after a cancelled contract");
  expectMatch(source, /accepted \? "Contrato aceito\. O carn[eê] está dispon[ií]vel no app do cliente/, "explain digital carnet access after acceptance");
  assert.equal(/Mostre os QR codes ao cliente/.test(source), false, "do not tell the operator to show QR codes after acceptance");
});

test("closing the mobile drawer restores focus to the control that opened it", () => {
  const source = read("src/components/app-shell.tsx");
  expectMatch(source, /const closeMenu = useCallback\(\(\) => \{[\s\S]*?requestAnimationFrame\(\(\) => trigger\?\.focus\(\)\)/, "restore focus after the inert main area is re-enabled");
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
