import Link from "next/link";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { BellRing, Wallet } from "lucide-react";
import { saveLowBalanceAlert } from "@/app/actions/ux-wave";
import { BureauConsultForm } from "@/components/bureau/consult-form";
import { BureauHistory } from "@/components/bureau/history";
import { loadBureauCatalog } from "@/lib/bureau/run";
import { storeCan } from "@/lib/store/permissions";
import { requireStoreCan } from "@/lib/store/context";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import { ErrorNote } from "@/components/ui";
import { StoreToast } from "@/components/store/store-toast";
import { PendingSubmit } from "@/components/pending-submit";
import { openDocument, sealDocument } from "@/lib/security/document-ref.mjs";

const BUREAU_ERRORS: Record<string, string> = {
  indisponivel: "Consulta indisponível no momento. Nada foi cobrado.",
  saldo_insuficiente: "Saldo insuficiente para esta consulta. Recarregue o saldo e tente de novo. Nada foi cobrado.",
  consulta_desligada: "As consultas de crédito estão desativadas pela CredMaisPay no momento.",
  consentimento_obrigatorio: "Marque a confirmação de autorização (LGPD) para consultar.",
  request_nonce_obrigatorio: "O formulário expirou. Recarregue a página antes de tentar novamente.",
  nonce_reutilizada: "O formulário mudou após o envio. Recarregue a página antes de tentar novamente.",
  request_nonce_indisponivel: "Não foi possível confirmar o envio. Recarregue a página e tente novamente.",
  documento_invalido: "CPF ou CNPJ inválido. Confira os números.",
  itens_invalidos: "Escolha ao menos um item válido para este tipo de documento.",
  cep_obrigatorio: "Um dos itens escolhidos precisa do CEP do consultado.",
  cep_invalido: "CEP inválido.",
  falha: "Não foi possível iniciar a consulta. Nada foi cobrado.",
};

/** Store tool: paid credit-bureau consultations from a prepaid balance. */
export default async function StoreBureauPage({ searchParams }: { searchParams: Promise<{ erro?: string; documento?: string; alerta?: string; ref?: string }> }) {
  const { client, storeId, membership } = await requireStoreCan(["vender", "consultas"]);
  const params = await searchParams;
  // Old links carried the document in the URL: move them to the opaque reference.
  if (/^[0-9A-Z]{11,14}$/.test(params.documento ?? "")) redirect(`/loja/consultas?ref=${sealDocument(params.documento!)}`);
  const [catalog, { data: balance, error: balanceError }, { data: recent, error: recentError }] = await Promise.all([
    loadBureauCatalog(client),
    client.from("store_credit_balances").select("balance_cents, low_balance_cents").eq("store_id", storeId).maybeSingle(),
    client.from("bureau_consultations").select("id, document, document_type, items, status, charged_cents, refunded_cents, created_at").eq("store_id", storeId).order("created_at", { ascending: false }).limit(5),
  ]);
  const balanceCents = Number(balance?.balance_cents ?? 0);
  // Default alert R$ 30,00 (also the database default); 0 turns it off.
  const thresholdCents = Number(balance?.low_balance_cents ?? 3000);
  const lowBalance = !balanceError && thresholdCents > 0 && balanceCents < thresholdCents;
  // The balance does not pay even the cheapest item of the catalog: no consultation can be sent.
  const cheapestCents = !catalog.loadError && catalog.items.length ? Math.min(...catalog.items.map((item) => item.store_cents)) : null;
  const cannotAfford = !balanceError && cheapestCents !== null && balanceCents < cheapestCents;
  const topUp = storeCan(membership, "financeiro") && storeCan(membership, "consultas");
  const opened = openDocument(params.ref) ?? "";
  const initialDocument = /^[0-9A-Z]{11,14}$/.test(opened) ? opened : "";

  return <div className="page-content store-list-page store-bureau ob-page lv-page">
    <div className="ob-hello"><div><p>{balanceError ? "Saldo indisponível" : `Saldo de ${formatCents(balanceCents)}`} · CPF ou CNPJ · item que o birô não retornar volta ao saldo</p><h1>Consultas de crédito</h1></div><div className="ob-acts"><Link className="ob-btn" href="/loja/consultas/precos">Ver preços</Link><Link className="ob-btn" href="/loja/consultas/historico">Histórico e extrato</Link></div></div>
    <p className="ob-quiet">Consulte os itens disponíveis para CPF ou CNPJ, com os preços e a estimativa de consumo do saldo antes do envio.</p>
    {params.erro === "alerta" ? <div className="form-error mb-4" role="alert">Informe um valor de alerta entre R$ 0,00 e R$ 10.000,00.</div>
      : params.erro && <div className="form-error mb-4" role="alert">{BUREAU_ERRORS[params.erro] ?? BUREAU_ERRORS.falha}</div>}
    <StoreToast message={params.alerta ? "Alerta de saldo baixo salvo." : null} />
    {cannotAfford && <div className="low-balance-banner" role="alert"><BellRing size={15} aria-hidden /> O saldo de {formatCents(balanceCents)} não cobre nem a consulta mais barata ({formatCents(cheapestCents!)}).{topUp ? <> <Link className="table-link action-control" href="/loja/consultas/recarga">Recarregar agora</Link></> : " Peça a recarga ao responsável pelo financeiro."}</div>}
    {lowBalance && !cannotAfford && <div className="low-balance-banner" role="alert"><BellRing size={15} aria-hidden /> Saldo baixo: {formatCents(balanceCents)}, abaixo do alerta de {formatCents(thresholdCents)}.{storeCan(membership, "financeiro") && storeCan(membership, "consultas") ? <> <Link className="table-link action-control" href="/loja/consultas/recarga">Recarregar agora</Link></> : " Peça a recarga ao responsável pelo financeiro."}</div>}
    <section className={`ob-card ob-dark balance-card${lowBalance || cannotAfford ? " is-low" : ""}`}><div className="flex flex-wrap items-center justify-between gap-3">
      <div><p className="ob-label"><Wallet size={16} aria-hidden="true" className="mr-1 inline" />Saldo para consultas</p><strong className={`lv-balance${lowBalance || cannotAfford ? " is-low" : ""}`}>{balanceError ? "—" : formatCents(balanceCents)}</strong></div>
      {storeCan(membership, "financeiro") && storeCan(membership, "consultas") && <Link className="ob-btn is-dark" href="/loja/consultas/recarga">Recarregar saldo</Link>}
    </div>
      {!balanceError && thresholdCents > 0 && <div className="balance-meter" role="img" aria-label={`Saldo de ${formatCents(balanceCents)}; alerta em ${formatCents(thresholdCents)}`}><i className="om-grow" style={{ width: `${Math.min(100, balanceCents / (thresholdCents * 4) * 100)}%` }} /><b style={{ left: "25%" }} /><small style={{ left: "25%" }}>alerta {formatCents(thresholdCents)}</small></div>}
      {balanceError ? <ErrorNote retry>Não foi possível consultar o saldo e o alerta. A consulta e a edição do alerta ficam indisponíveis até os valores carregarem.</ErrorNote> : <details className="mt-2"><summary className="disclosure-button">Alerta de saldo baixo: {thresholdCents > 0 ? formatCents(thresholdCents) : "desligado"}</summary>
        <form action={saveLowBalanceAlert} className="inline-actions mt-2">
          <label className="form-field !m-0">Avisar quando o saldo ficar abaixo de (R$)<input name="threshold" inputMode="decimal" defaultValue={(thresholdCents / 100).toFixed(2).replace(".", ",")} pattern="\d{1,5}([.,]\d{1,2})?" required /></label>
          <PendingSubmit className="button-secondary" disabled={catalog.preview}>Salvar alerta</PendingSubmit>
          <small className="text-muted">Aviso no sino e nesta tela. Use 0 para desligar.</small>
        </form>
      </details>}
    </section>
    {catalog.loadError ? <ErrorNote retry>Não foi possível consultar os itens ou as configurações de preço. Nenhuma estimativa de preço foi presumida.</ErrorNote>
      : !catalog.configured && !catalog.preview ? <p className="form-error" role="alert">Consulta indisponível no momento. Veja o histórico ou fale com a CredMaisPay.</p>
      : !catalog.storeEnabled ? <p className="form-error" role="alert">{BUREAU_ERRORS.consulta_desligada}</p>
      : catalog.items.length === 0 ? <p className="empty-state">Nenhum item de consulta disponível no catálogo. Fale com a CredMaisPay.</p>
      : !balanceError && <section className="ob-card" id="consultar">
        <BureauConsultForm items={catalog.items} balanceCents={balanceCents} requestNonce={randomUUID()} initialDocument={initialDocument} bundles={catalog.bundles} preview={catalog.preview} />
        <p className="mt-2 text-xs text-muted">Preços por item já com a taxa da CredMaisPay{catalog.updatedAt ? ` · preços atualizados em ${formatDateTime(catalog.updatedAt)}` : ""}. Item que o birô não retornar é estornado no saldo. <Link className="row-subtle-link" href="/loja/consultas/precos">Ver tabela de preços</Link></p>
      </section>}
    <section className="ob-card">
      <div className="panel-header"><div><h2>Últimas consultas</h2><p>Até 5 consultas mais recentes.</p></div><Link className="button-secondary" href="/loja/consultas/historico">Ver histórico completo</Link></div>
      {recentError ? <ErrorNote retry>Não foi possível carregar as consultas recentes.</ErrorNote> : <BureauHistory rows={recent ?? []} />}
    </section>
  </div>;
}
