import { HelpPage } from "@/components/help-page";
import { requireStore } from "@/lib/store/context";
import { formatCents } from "@/lib/ui/labels";

/** How the service works for the store, with the current fees read from the platform settings. */
export default async function StoreHelpPage() {
  const { client } = await requireStore(true);
  const [{ data: settings }, { data: storeFees }] = await Promise.all([
    client.from("platform_settings").select("commission_rate_bps, monthly_fee_cents, setup_fee_cents, trial_days, hours_start, hours_end, support_phone, support_email").eq("singleton", true).maybeSingle(),
    client.rpc("store_effective_fees").maybeSingle<{ commission_rate_bps: number | null; monthly_fee_cents: number | null }>(),
  ]);
  // The store's own terms win over the platform defaults.
  const commission = `${(Number(storeFees?.commission_rate_bps ?? settings?.commission_rate_bps ?? 500) / 100).toFixed(2).replace(".", ",")}%`;
  const monthlyFeeCents = Number(storeFees?.monthly_fee_cents ?? settings?.monthly_fee_cents ?? 9990);
  return <HelpPage eyebrow="Área da loja" title="Como funciona" intro="O crediário da CredMaisPay: você vende, a CredMaisPay analisa, cobra o cliente e repassa a sua parte." shortcuts={["/ — ir para a busca", "n — nova solicitação", "A− / A+ no topo — tamanho do texto"]} sections={[
    { title: "Venda no crediário", items: [
      { q: "1. Simule", a: "Veja as parcelas antes de preencher a ficha.", href: "/loja/simulador", link: "Simulador" },
      { q: "2. Envie a ficha", a: "Dados do cliente, proposta e documentos (RG/CNH, comprovante de endereço, 3 extratos e holerite). PDF, JPG ou PNG até 20 MB.", href: "/loja/solicitacoes/nova", link: "Nova solicitação" },
      { q: "3. Aguarde a análise", a: `Uma pessoa da CredMaisPay analisa, em geral das ${settings?.hours_start ?? 9}h às ${settings?.hours_end ?? 18}h. Marque “cliente aguardando na loja” para ter prioridade.` },
      { q: "4. Conclua a venda", a: "Com a aprovação, confirme o primeiro vencimento e entregue o carnê. A aprovação tem validade." },
    ] },
    { title: "Dinheiro", items: [
      { q: "Quem cobra o cliente?", a: "A CredMaisPay, em nome dela: boletos, lembretes e cobrança dos atrasos. A loja não cobra." },
      { q: "Quanto a loja recebe?", a: `A entrada e o valor do produto (sem o acréscimo das parcelas), menos a comissão de ${commission}, conforme o cliente paga.`, href: "/loja/repasses", link: "Repasses" },
      { q: "Multa e juros", a: "Ficam com a CredMaisPay e não mudam o seu repasse." },
      { q: "Mensalidade", a: `Depois de ${settings?.trial_days ?? 30} dias grátis: taxa de adesão de ${formatCents(Number(settings?.setup_fee_cents ?? 9990))} e ${monthlyFeeCents > 0 ? `mensalidade de ${formatCents(monthlyFeeCents)}` : "sem mensalidade"}.`, href: "/loja/mensalidade", link: "Mensalidade" },
    ] },
    { title: "Vender mais", items: [
      { q: "Mande a simulação ao cliente", a: "No simulador, escolha o produto e toque em “Mandar ao cliente”: o WhatsApp abre com as opções de parcela.", href: "/loja/simulador", link: "Simular parcelas" },
      { q: "Divulgue a ficha online", a: "O cliente preenche a ficha e manda as fotos de casa. Crie um link por vendedor ou rede social para saber de onde vêm as fichas.", href: "/loja/divulgacao", link: "Link e cartaz" },
      { q: "Chame quem pode comprar de novo", a: "Clientes que pagam em dia aparecem em “Prontos para nova compra”, com a mensagem pronta para o WhatsApp.", href: "/loja/recompra", link: "Clientes para nova compra" },
    ] },
    { title: "Dúvidas e suporte", items: [
      { q: "Falar com a CredMaisPay", a: "Abra um chamado (também pela tela da solicitação).", href: "/loja/suporte", link: "Suporte" },
      { q: "Contato", a: [settings?.support_phone, settings?.support_email].filter(Boolean).join(" · ") || "Pelo suporte no sistema." },
      { q: "Segurança", a: "Ative a verificação em duas etapas em Minha conta. Cada pessoa da equipe deve ter o próprio acesso.", href: "/loja/conta", link: "Minha conta" },
    ] },
  ]} />;
}
