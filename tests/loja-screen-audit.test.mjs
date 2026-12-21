import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const store = (path) => read("src/app/loja/" + path);

test("o Balcão informa quem age e envia o operador da loja ao passo correto", () => {
  const home = store("page.tsx");
  const priorities = store("overview-priorities.tsx");
  assert.match(home, /Próxima ação: CredCompras/);
  assert.match(home, /Acompanhar solicitação/);
  assert.match(priorities, /Quem precisa agir: \{owner\}/);
  assert.match(priorities, /items\.slice\(0, limit\)/);
});

test("a TV não conta aprovações sem validade consultada como válidas", () => {
  const source = store("tv/page.tsx");
  assert.match(source, /rpc\("store_approved_waiting_count", \{\}\)/);
  assert.match(source, /approvalUnavailable \? null : approved\.data/);
  assert.doesNotMatch(source, /\.limit\(500\)/);
  assert.doesNotMatch(source, /om-ticker/);
});

test("uma ficha convertida mantém o retorno à fila e protege o CPF na lista", () => {
  const source = store("fichas/page.tsx");
  assert.match(source, /fichasReturnParam\(returnQuery\)/);
  assert.match(source, /href=.*application\.id.*returnParam/);
  assert.match(source, /hideCpf\(row\.cpf\)/);
  assert.match(source, /canSell.*Ver CPF completo.*formatCpf\(row\.cpf\)/);
});

test("histórico da venda usa as taxas gravadas e mostra comissão apenas ao financeiro autorizado", () => {
  const summary = store("solicitacoes/[id]/resumo/page.tsx");
  assert.match(summary, /percentage\(sale\.addon_rate_bps\)/);
  assert.match(summary, /const canReviewCommission = sale\.payout_model === "advance" && storeCan\(membership, "repasses_ler"\)/);
  assert.match(summary, /canReviewCommission && .*percentage\(sale\.commission_rate_bps\)/);
  assert.match(summary, /acceptedContract\?\.accepted_at &&/);
  assert.doesNotMatch(summary, /platform_settings/);
});

test("recebimentos distingue o valor bruto da venda do total líquido", () => {
  const source = store("repasses/page.tsx");
  assert.match(source, /payout\.source === "advance" \? "Valor da venda antes da comissão"/);
  assert.match(source, /scope="col">Valor bruto/);
  assert.match(source, /scope="col">Valor líquido da loja/);
});

test("recebimentos separa o que aguarda aprovação, o envio pendente, a revisão e o valor creditado", () => {
  const source = store("repasses/page.tsx");
  assert.match(source, /label: "Em conferência pela CredCompras".*total\(\["awaiting_approval"\]\)/);
  assert.match(source, /label: "Vai cair na sua conta".*total\(\["pending", "processing"\]\)/);
  assert.match(source, /label: "Envio com problema".*total\(\["failed"\]\)/);
  assert.match(source, /label: `Já caiu na sua conta em \$\{monthLabel\}`.*formatCents\(landedTotal\)/);
  assert.match(source, /const undatedCents = calendar\?\.undated_cents \?\? 0;/);

  const home = store("page.tsx");
  assert.match(home, /payoutRows\.filter\(\(row\) => \["awaiting_approval", "pending", "processing"\]\.includes\(row\.status\)\)/);
  assert.match(home, /payoutRows\.filter\(\(row\) => row\.status === "failed"\)/);
  assert.match(home, /payoutInReview > 0 && <Link key="payout-review" href="\/loja\/repasses\?filtro=revisao"/);
});

test("bloqueio de mensalidade mantém o suporte e omite o retorno ao hub financeiro", () => {
  const source = store("mensalidade/page.tsx");
  assert.match(source, /requireStore\(true\)/);
  assert.match(source, /if \(!storeCan\(membership, "mensalidade_ler"\)\)/);
  assert.match(source, /backHref=\{blocked \|\| billingCheckError \? undefined : "\/loja\/financeiro"\}/);
  assert.match(source, /Aguardando confirmação do banco/);
  assert.match(source, /href="\/loja\/suporte\?novo=1#novo"/);
});

test("o resumo só anuncia recibo para uma entrada confirmada", () => {
  const source = store("solicitacoes/[id]/resumo/page.tsx");
  assert.match(source, /const hasReceipt = sale\.entry_cents > 0 && sale\.entry_status === "paid"/);
  assert.match(source, /hasReceipt \? "Resumo e recibo" : "Resumo da compra"/);
  assert.match(source, /hasReceipt && <section className="sale-receipt">/);
  assert.doesNotMatch(source, /Os boletos ficam no app do cliente/);
});
