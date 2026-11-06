import Link from "next/link";
import { BellRing, Wallet } from "lucide-react";
import { saveLowBalanceAlert } from "@/app/actions/ux-wave";
import { BureauConsultForm } from "@/components/bureau/consult-form";
import { BureauHistory } from "@/components/bureau/history";
import { loadBureauCatalog } from "@/lib/bureau/run";
import { storeCan } from "@/lib/store/permissions";
import { requireStoreCan } from "@/lib/store/context";
import { formatCents, formatDateTime } from "@/lib/ui/labels";

const BUREAU_ERRORS: Record<string, string> = {
  indisponivel: "Consulta indisponível no momento. Nada foi cobrado.",
  saldo_insuficiente: "Saldo insuficiente para esta consulta. Recarregue o saldo e tente de novo. Nada foi cobrado.",
  consulta_desligada: "As consultas de crédito estão desativadas pela CredMaisPay no momento.",
  consentimento_obrigatorio: "Marque a confirmação de autorização (LGPD) para consultar.",
  documento_invalido: "CPF ou CNPJ inválido. Confira os números.",
  itens_invalidos: "Escolha ao menos um item válido para este tipo de documento.",
  cep_obrigatorio: "Um dos itens escolhidos precisa do CEP do consultado.",
  cep_invalido: "CEP inválido.",
  falha: "Não foi possível iniciar a consulta. Nada foi cobrado.",
};

/** Store tool: paid credit-bureau consultations from a prepaid balance. */
export default async function StoreBureauPage({ searchParams }: { searchParams: Promise<{ erro?: string; documento?: string; alerta?: string }> }) {
  const { client, storeId, membership } = await requireStoreCan("vender");
  const params = await searchParams;
  const [catalog, { data: balance }, { data: recent }] = await Promise.all([
    loadBureauCatalog(client),
    client.from("store_credit_balances").select("balance_cents, low_balance_cents").eq("store_id", storeId).maybeSingle(),
    client.from("bureau_consultations").select("id, document, document_type, items, status, charged_cents, refunded_cents, created_at").eq("store_id", storeId).order("created_at", { ascending: false }).limit(5),
  ]);
  const balanceCents = Number(balance?.balance_cents ?? 0);
  // Default alert R$ 30,00 (also the database default); 0 turns it off.
  const thresholdCents = Number(balance?.low_balance_cents ?? 3000);
  const lowBalance = thresholdCents > 0 && balanceCents < thresholdCents;
  const initialDocument = /^[0-9A-Z]{11,14}$/.test(params.documento ?? "") ? params.documento! : "";

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Área da loja</p><h1>Consultas de crédito</h1><p>Score, restrições SPC/Serasa/Boa Vista, protestos e Receita de CPF ou CNPJ, pagos com o saldo da loja.</p></div></div>
    {params.erro === "alerta" ? <div className="form-error mb-4" role="alert">Informe um valor de alerta entre R$ 0,00 e R$ 10.000,00.</div>
      : params.erro && <div className="form-error mb-4" role="alert">{BUREAU_ERRORS[params.erro] ?? BUREAU_ERRORS.falha}</div>}
    {params.alerta && <div className="info-banner" role="status">Alerta de saldo baixo salvo.</div>}
    {lowBalance && <div className="low-balance-banner" role="alert"><BellRing size={15} aria-hidden /> Saldo baixo: {formatCents(balanceCents)}, abaixo do alerta de {formatCents(thresholdCents)}.{storeCan(membership, "financeiro") ? <> <Link className="table-link action-control" href="/loja/consultas/recarga">Recarregar agora</Link></> : " Peça a recarga ao responsável pelo financeiro."}</div>}
    <section className="detail-card mb-3"><div className="flex flex-wrap items-center justify-between gap-3">
      <div><p className="eyebrow !mb-0"><Wallet size={13} className="mr-1 inline" />Saldo para consultas</p><strong className="metric-value">{formatCents(balanceCents)}</strong></div>
      {storeCan(membership, "financeiro") && <Link className="button-secondary" href="/loja/consultas/recarga">Recarregar saldo</Link>}
    </div>
      <details className="mt-2"><summary className="table-link cursor-pointer disclosure-button">Alerta de saldo baixo: {thresholdCents > 0 ? formatCents(thresholdCents) : "desligado"}</summary>
        <form action={saveLowBalanceAlert} className="inline-actions mt-2">
          <label className="form-field !m-0">Avisar quando o saldo ficar abaixo de (R$)<input name="threshold" inputMode="decimal" defaultValue={(thresholdCents / 100).toFixed(2).replace(".", ",")} pattern="\d{1,5}([.,]\d{1,2})?" required /></label>
          <button className="button-secondary" type="submit">Salvar alerta</button>
          <small className="text-muted">Aviso no sino e nesta tela. Use 0 para desligar.</small>
        </form>
      </details>
    </section>
    {!catalog.configured ? <p className="form-error" role="alert">Consulta indisponível no momento.</p>
      : !catalog.storeEnabled ? <p className="form-error" role="alert">{BUREAU_ERRORS.consulta_desligada}</p>
      : <section className="detail-card mb-3">
        <BureauConsultForm items={catalog.items} balanceCents={balanceCents} initialDocument={initialDocument} bundles={catalog.bundles} />
        <p className="mt-2 text-[11px] text-muted">Preços por item já com a taxa da CredMaisPay{catalog.updatedAt ? ` · preços atualizados em ${formatDateTime(catalog.updatedAt)}` : ""}. Item que o birô não retornar é estornado no saldo. <Link className="table-link action-control" href="/loja/consultas/precos">Ver tabela de preços</Link></p>
      </section>}
    <section className="panel">
      <div className="panel-header"><div><h2>Últimas consultas</h2><p><Link className="table-link action-control" href="/loja/consultas/historico">Ver histórico completo</Link></p></div></div>
      <BureauHistory rows={recent ?? []} />
    </section>
  </div>;
}
