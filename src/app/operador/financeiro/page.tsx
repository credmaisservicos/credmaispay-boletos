import type { Metadata } from "next";
import { FinanceHeading, FinanceSummary, FinanceTools } from "@/components/finance-workspace";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import type { Database } from "@/lib/supabase/database.types";
import { formatCents } from "@/lib/ui/labels";

export const metadata: Metadata = { title: "Financeiro · CredMaisPay" };

export default async function OperatorFinancePage() {
  const { client, membership, user } = await requireOperator();
  const canManage = operatorCan(membership.operator_role ?? "admin", "finance");
  const [reviews, payouts, recent] = await Promise.all([
    client.rpc("operator_reconciliation_summary"),
    client.rpc("payout_status_summary"),
    canManage && user ? client.from("reconciliation_reviews").select("kind,ref").eq("reviewed_by", user.id)
      .order("created_at", { ascending: false }).order("id").limit(1).maybeSingle() : null,
  ]);
  const lastReview = recent?.error ? null : recent?.data;
  const lastReviewHref = lastReview?.ref ? `/operador/conciliacao?${new URLSearchParams({ historico: "1", tipo: lastReview.kind, ref: lastReview.ref })}` : null;

  const reviewRows = !reviews.error && Array.isArray(reviews.data) ? reviews.data as Database["public"]["Functions"]["operator_reconciliation_summary"]["Returns"] : null;
  const payoutRows = !payouts.error && Array.isArray(payouts.data) ? payouts.data as Database["public"]["Functions"]["payout_status_summary"]["Returns"] : null;
  const payoutsAvailable = payoutRows !== null;
  const openReviews = reviewRows?.reduce((sum, row) => sum + Number(row.item_count), 0) ?? null;
  const byStatus = new Map((payoutRows ?? []).map((row) => [row.status, row]));
  const awaiting = byStatus.get("awaiting_approval");
  const authorized = byStatus.get("pending");
  const processing = byStatus.get("processing");
  const failed = byStatus.get("failed");

  return <div className="page-content ob-page">
    <FinanceHeading title="Financeiro de hoje" description="Posição atual das pendências de pagamentos e transferências às lojas." />
    {(!reviewRows || !payoutsAvailable) && <ErrorNote retry>Parte do resumo financeiro está indisponível. As ferramentas abaixo continuam acessíveis.</ErrorNote>}
    <FinanceSummary label="Pendências financeiras" metrics={[
      { label: "Ocorrências para conciliar", value: openReviews ?? "Indisponível", detail: "Divergências abertas de pagamentos e repasses.", href: "/operador/conciliacao" },
      { label: "Antecipações aguardando aprovação", value: payoutsAvailable ? Number(awaiting?.item_count ?? 0) : "Indisponível", detail: payoutsAvailable ? `${formatCents(Number(awaiting?.amount_cents ?? 0))} aguardando análise` : undefined, href: "/operador/repasses#a-aprovar" },
      { label: "Envios com falha", value: payoutsAvailable ? Number(failed?.item_count ?? 0) : "Indisponível", detail: "Transferências às lojas que precisam de revisão.", href: "/operador/repasses?filtro=falhas#historico" },
      { label: "Aprovadas, aguardando envio", value: payoutsAvailable ? Number(authorized?.item_count ?? 0) : "Indisponível", detail: payoutsAvailable ? `${formatCents(Number(authorized?.amount_cents ?? 0))} na fila de envio` : undefined, href: "/operador/repasses?filtro=autorizadas#historico" },
      { label: "Em envio pelo banco", value: payoutsAvailable ? Number(processing?.item_count ?? 0) : "Indisponível", detail: payoutsAvailable ? `${formatCents(Number(processing?.amount_cents ?? 0))} aguardando confirmação` : undefined, href: "/operador/repasses?filtro=processando#historico" },
    ]} />
    <div className="grid gap-4 xl:grid-cols-3">
      <FinanceTools title="Conferir e transferir" items={[
        { label: "Conciliar pagamentos e repasses", description: "Confira baixas, duplicidades, estornos e confirmações sem vínculo.", href: "/operador/conciliacao" },
        ...(lastReviewHref ? [{ label: "Retomar a última conferência", description: "Abra o último registro de conferência feito pela sua conta.", href: lastReviewHref }] : []),
        ...(canManage ? [{ label: "Ver conferências registradas", description: "Consulte decisões, evidências e correções anteriores.", href: "/operador/conciliacao?historico=1" }] : []),
        { label: canManage ? "Aprovar e acompanhar antecipações" : "Acompanhar antecipações", description: "Veja destinos, pendências, envios e confirmações do banco.", href: "/operador/repasses" },
        ...(canManage ? [
          { label: "Abrir histórico de movimentações", description: "Consulte emissões, recebimentos, transferências, tarifas e eventos do Asaas.", href: "/operador/movimentacoes" },
          { label: "Consultar tesouraria Asaas", description: "Veja saldo, movimentos e origem dos valores.", href: "/operador/tesouraria" },
        ] : []),
      ]} />
      <FinanceTools title="Cobrar e acompanhar parcelas" items={[
        { label: "Abrir cobrança de hoje", description: "Veja os contatos e os pagamentos que exigem atenção.", href: "/operador/cobranca-hoje" },
        { label: "Carteira e recuperação", description: "Abra a carteira atual, os acordos vencidos e as perdas e recuperações por mês.", href: "/operador/vencidas" },
        { label: "Localizar parcelas e boletos", description: "Acompanhe emissão, situação e baixa por compra.", href: "/operador/cobrancas" },
        ...(canManage ? [{ label: "Trabalhar cobranças em lote", description: "Revise o arquivo e confirme a operação disponível para o perfil.", href: "/operador/cobrancas/lote" }] : []),
      ]} />
      <FinanceTools title="Fechar e acompanhar resultados" items={[
        { label: "Conferir fechamento do mês", description: "Compare pagamentos, baixas e repasses do período.", href: "/operador/fechamento" },
        { label: "Consultar mensalidades", description: "Acompanhe a adesão e as cobranças das lojas.", href: "/operador/mensalidades" },
        { label: "Ver indicadores financeiros", description: "Compare os resultados e abra os registros do período.", href: "/operador/relatorios" },
        ...(canManage ? [{ label: "Consultar custos e resultado", description: "Veja as tarifas e os custos da operação.", href: "/operador/custos" }] : []),
        ...(operatorCan(membership.operator_role ?? "admin", "admin") ? [{ label: "Histórico de alterações financeiras", description: "Confira a autoria e os dados das alterações registradas.", href: "/operador/auditoria?grupo=dinheiro" }] : []),
      ]} />
    </div>
  </div>;
}
