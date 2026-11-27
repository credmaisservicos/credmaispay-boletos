import assert from "node:assert/strict";
import test from "node:test";
import { helpGuidesForPath, prepareHelp, makeHelpReply, prepareTutorialHelp, supportGuideReplies } from "../src/lib/support-knowledge.mjs";

test("support shares the 20 standard answers with operator replies and limits related help by capability", () => {
  const replies = supportGuideReplies("antecipacao");
  assert.equal(new Set(replies.map(reply => reply.id)).size, 20);
  assert.equal(replies[0].id, "guide-antecipacao");
  assert.equal(helpGuidesForPath("/loja/repasses", { finance: false }).length, 0);
  assert.ok(helpGuidesForPath("/loja/repasses", { finance: true }).some(guide => guide.id === "antecipacao"));
  assert.ok(helpGuidesForPath("/loja/solicitacoes/qa", { sales: true }).some(guide => guide.id === "documentos"));
  assert.equal(helpGuidesForPath("/loja/repasses-indev", { finance: true }).length, 0);
});

test("answers verified operational questions and respects the store role", () => {
  const result = prepareHelp("Como consultar os repasses?", { finance: true, sales: true });
  assert.ok(result.candidates.includes("repasses"));
  assert.equal(makeHelpReply("repasses", result, "guias").href, "/loja/repasses");
  assert.ok(!prepareHelp("Como consultar os repasses?", { finance: false, sales: true }).candidates.includes("repasses"));
});

test("an incident, request for a person and missing knowledge go to the human queue", () => {
  for (const input of ["Meu Pix não caiu", "Quero falar com uma pessoa", "Explique a física quântica", "Meu cliente foi recusado, por quê?"]) {
    const result = prepareHelp(input, { finance: true, sales: true });
    assert.equal(result.candidates.length, 0);
    assert.equal(makeHelpReply(null, result, "guias").kind, "handoff");
  }
});

test("the classifier only receives a fixed vocabulary and validates guide IDs", () => {
  const result = prepareHelp("Como consultar meus repasses? José Ferreira, CPF 123.456.789-10, senha Zqxw897 e https://terceiro.example/a", { finance: true });
  const outbound = JSON.stringify({ clues: result.clues, candidates: result.candidates });
  assert.doesNotMatch(outbound, /José|Ferreira|123|Zqxw|terceiro/);
  assert.equal(makeHelpReply("url-inventada", result, "ia").kind, "handoff");
});

test("the store tutorial answers modules outside the curated shortlist using editorial terms", () => {
  const catalog = [{ slug: "agenda-de-vendas", title: "Agenda da loja" }, { slug: "privacidade", title: "Privacidade da conta" }];
  const result = prepareTutorialHelp("Como abro a agenda? Maria Silva 12345678900", catalog);
  assert.equal(result.best, "agenda-de-vendas");
  assert.deepEqual(result.clues, ["como", "agenda"]);
});
