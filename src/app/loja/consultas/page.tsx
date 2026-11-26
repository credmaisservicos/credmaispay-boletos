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
import { StoreCrumb } from "@/components/store/store-crumb";
import { StoreToast } from "@/components/store/store-toast";
import { PendingSubmit } from "@/components/pending-submit";
import { openDocument, sealDocument } from "@/lib/security/document-ref.mjs";
import styles from "./consultas.module.css";

const BUREAU_ERRORS: Record<string, string> = {
  indisponivel: "Consulta indisponível no momento. Nada foi cobrado.",
  saldo_insuficiente: "Saldo insuficiente para esta consulta. Recarregue o saldo e tente de novo. Nada foi cobrado.",
  consulta_desligada: "As consultas de crédito estão desativadas pela CredMaisPay no momento.",
  submission_uncertain: "O birô pode ter recebido a consulta. Não envie outra; a CredMaisPay está reconciliando a solicitação e o saldo permanece reservado.",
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
  const { client, storeId, membership } = await requireStoreCan("consultas_fazer");
  const params = await searchParams;
  // Old links carried the document in the URL: move them to the opaque reference.
  if (/^[0-9A-Z]{11,14}$/.test(params.documento ?? "")) redirect(`/loja/consultas?ref=${sealDocument(params.documento!)}`);
  const [catalog, { data: balance, error: balanceError }, { data: recent, error: recentError }, { data: pendingSubmission, error: pendingSubmissionError }] = await Promise.all([
    loadBureauCatalog(client),
    client.from("store_credit_balances").select("balance_cents, low_balance_cents").eq("store_id", storeId).maybeSingle(),
    client.from("bureau_consultations").select("id, document, document_type, items, status, charged_cents, refunded_cents, created_at").eq("store_id", storeId).order("created_at", { ascending: false }).limit(5),
    client.from("bureau_consultations").select("id").eq("store_id", storeId).eq("status", "processando").is("provider_id", null).limit(1).maybeSingle(),
  ]);
  const consultationSubmissionBlocked = Boolean(pendingSubmission || pendingSubmissionError);
  const balanceCents = Number(balance?.balance_cents ?? 0);
  // Default alert R$ 30,00 (also the database default); 0 turns it off.
  const thresholdCents = Number(balance?.low_balance_cents ?? 3000);
  const lowBalance = !balanceError && thresholdCents > 0 && balanceCents < thresholdCents;
  // The balance does not pay even the cheapest item of the catalog: no consultation can be sent.
  const cheapestCents = !catalog.loadError && catalog.items.length ? Math.min(...catalog.items.map((item) => item.store_cents)) : null;
  const cannotAfford = !balanceError && cheapestCents !== null && balanceCents < cheapestCents;
  const topUp = storeCan(membership, "consultas_recarregar");
  const opened = openDocument(params.ref) ?? "";
  const initialDocument = /^[0-9A-Z]{11,14}$/.test(opened) ? opened : "";

  return <div className="page-content store-list-page store-bureau ob-page lv-page">
    <header className="ob-hello task-workspace"><div><StoreCrumb parent="Loja" href="/loja">Consulta de crédito (bureau)</StoreCrumb><h1>Consulta de crédito (bureau)</h1><p>Serviço pago para consultar dados externos de CPF ou CNPJ. Confira os itens e o custo antes de usar o saldo da loja.</p></div>
      <div className="ob-acts"><Link className="ob-btn" href="/loja/consultas/historico">Histórico e extrato</Link><Link className="ob-btn" href="/loja/consultas/precos">Ver preços</Link>{storeCan(membership, "clientes_ler") && storeCan(membership, "propostas_criar") && <Link className="ob-btn" href="/loja/consulta">Buscar cliente pelo CPF</Link>}</div>
    </header>
    <StoreToast message={params.alerta ? "Alerta de saldo baixo salvo." : null} />
    <section className={`ob-card task-workspace ${styles.balance}`} aria-labelledby="saldo-consultas"><div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 id="saldo-consultas" className="text-sm font-bold"><Wallet size={16} aria-hidden="true" className="mr-1 inline" />Saldo para consultas</h2><strong className={`lv-balance${lowBalance || cannotAfford ? " is-low" : ""}`}>{balanceError ? "—" : formatCents(balanceCents)}</strong></div>
      {topUp && <Link className={`ob-btn${cannotAfford ? " is-dark" : ""}`} href="/loja/consultas/recarga">Recarregar saldo</Link>}
    </div>
      {(cannotAfford || lowBalance) && <p className={styles.lowBalance} role={cannotAfford ? "alert" : "status"}><BellRing size={16} aria-hidden /> <span>{cannotAfford ? `Saldo insuficiente para o item de menor preço (${formatCents(cheapestCents!)}).` : `Saldo abaixo do alerta de ${formatCents(thresholdCents)}.`}{!topUp && " Peça uma recarga à pessoa responsável pelo financeiro."}</span></p>}
      {balanceError ? <ErrorNote retry>Não foi possível carregar o saldo. Atualize para consultar ou editar o alerta.</ErrorNote> : <details open={params.erro === "alerta"}><summary className="disclosure-button">Alerta de saldo baixo · {thresholdCents > 0 ? formatCents(thresholdCents) : "desligado"}</summary>
        <form action={saveLowBalanceAlert} className="grid gap-2">
          <label className="form-field !m-0">Avisar quando o saldo ficar abaixo de (R$)<input name="threshold" inputMode="decimal" defaultValue={(thresholdCents / 100).toFixed(2).replace(".", ",")} pattern="\d{1,5}([.,]\d{1,2})?" required aria-describedby={params.erro === "alerta" ? "alerta-saldo-erro" : undefined} aria-invalid={params.erro === "alerta" || undefined} /></label>
          {params.erro === "alerta" && <p id="alerta-saldo-erro" className="form-error" role="alert">Informe um valor entre R$ 0,00 e R$ 10.000,00.</p>}
          <p className="ob-quiet">O aviso aparece nas notificações e nesta tela. Digite 0 para desligar.</p>
          <div className="ob-acts"><PendingSubmit className="button-secondary" disabled={catalog.preview}>Salvar alerta</PendingSubmit></div>
        </form>
      </details>}
    </section>
    <section className={`ob-card ob-dark ${styles.consult}`} id="consultar" aria-labelledby="nova-consulta">
      <div className="ob-head"><div><h2 id="nova-consulta">Nova consulta</h2><p>Informe o documento, escolha os itens e confirme a autorização ou finalidade legítima antes de enviar.</p></div></div>
      {params.erro && params.erro !== "alerta" && <p className="form-error" role="alert">{BUREAU_ERRORS[params.erro] ?? BUREAU_ERRORS.falha}</p>}
      {pendingSubmissionError && <ErrorNote retry>Não foi possível conferir se há uma consulta sem protocolo confirmado.</ErrorNote>}
      {pendingSubmission && <p className="form-error" role="alert">Uma consulta aguarda confirmação do birô. Confira o andamento no histórico para evitar cobrança duplicada. <Link className="table-link action-control" href="/loja/consultas/historico#consultas">Abrir histórico</Link> <Link className="table-link action-control" href="/loja/suporte?novo=1#novo">Falar com a CredMaisPay</Link></p>}
      {catalog.loadError ? <ErrorNote retry>Não foi possível carregar os itens e preços da consulta.</ErrorNote>
        : !catalog.configured && !catalog.preview ? <p className="form-error" role="alert">Nova consulta indisponível. Você ainda pode abrir o histórico.</p>
        : !catalog.storeEnabled ? <p className="form-error" role="alert">{BUREAU_ERRORS.consulta_desligada}</p>
        : catalog.items.length === 0 ? <p className="empty-state">Nenhum item disponível. <Link className="table-link action-control" href="/loja/suporte?novo=1#novo">Falar com a CredMaisPay</Link></p>
        : !balanceError && !consultationSubmissionBlocked && <>
          <BureauConsultForm key={initialDocument ? params.ref : undefined} items={catalog.items} balanceCents={balanceCents} requestNonce={randomUUID()} initialDocument={initialDocument} bundles={catalog.bundles} preview={catalog.preview} />
          <p className="ob-quiet">Os preços incluem a taxa da CredMaisPay{catalog.updatedAt ? ` e foram atualizados em ${formatDateTime(catalog.updatedAt)}` : ""}. Itens que o birô não retornar serão estornados no saldo.</p>
        </>}
    </section>
    <section className="ob-card">
      <div className="ob-head"><div><h2>Últimas consultas</h2><p>Até cinco consultas da loja.</p></div></div>
      {recentError ? <ErrorNote retry>Não foi possível carregar as consultas recentes.</ErrorNote> : recent?.length ? <BureauHistory rows={recent} /> : <p className="ob-quiet">O andamento e o laudo aparecem aqui após o envio da consulta.</p>}
    </section>
  </div>;
}
