import { PageHeader } from "@/components/chronicle/page-header";
import "../bureau.css";
import Link from "next/link";
import { QrCode } from "lucide-react";
import { createStoreCreditTopup } from "@/app/actions/bureau";
import { CopyButton } from "@/components/copy-button";
import { PixQr } from "@/components/billing/pix-qr";
import { ErrorNote } from "@/components/ui";
import { PendingSubmit } from "@/components/pending-submit";
import { RetryButton } from "@/components/retry-button";
import { ListPagination } from "@/components/list-pagination";
import { StoreCrumb } from "@/components/store/store-crumb";
import { requireStoreCan } from "@/lib/store/context";
import { storeListPage } from "@/lib/store/list-filters";
import { bureauTopupState } from "@/lib/bureau/store-filters";
import { getBankConfig } from "@/lib/bank/asaas";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isPreviewMode } from "@/lib/preview/client";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import styles from "../consultas.module.css";

const ERRORS: Record<string, string> = {
  valor: "Informe um valor de R$ 50,00 a R$ 10.000,00.", invalid: "Informe um valor de R$ 50,00 a R$ 10.000,00.",
  not_configured: "A geração de Pix está indisponível. Fale com a CredMaisPay.",
  failed: "Não foi possível gerar o Pix agora. Confira os Pix disponíveis abaixo antes de tentar novamente.",
};

/** Read-only lists remain available when Pix generation is unavailable. Only the finance role creates a top-up. */
export default async function StoreBureauTopupPage({ searchParams }: { searchParams: Promise<{ erro?: string; pix?: string; pagina?: string }> }) {
  const { client, storeId } = await requireStoreCan("consultas_recarregar");
  const [params, preview] = await Promise.all([searchParams, isPreviewMode()]);
  const bankReady = !preview && Boolean(getBankConfig() && createSupabaseAdminClient());
  const pageSize = 25;
  let page = storeListPage(params.pagina);
  const load = (at: number) => client.from("store_credit_topups").select("id, amount_cents, status, pix_copy_paste, charge_expires_at, paid_at, created_at", { count: "exact" }).eq("store_id", storeId).order("created_at", { ascending: false }).order("id", { ascending: false }).range((at - 1) * pageSize, at * pageSize - 1);
  const [{ data: balance, error: balanceError }, active, initial] = await Promise.all([
    client.from("store_credit_balances").select("balance_cents").eq("store_id", storeId).maybeSingle(),
    client.from("store_credit_topups").select("id, amount_cents, pix_copy_paste, charge_expires_at, created_at", { count: "exact" }).eq("store_id", storeId).eq("status", "open").not("pix_copy_paste", "is", null).gt("charge_expires_at", new Date().toISOString()).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(10),
    load(page),
  ]);
  let history = initial;
  if (page > 1 && (history.error?.code === "PGRST103" || (!history.error && page > Math.max(1, Math.ceil((history.count ?? 0) / pageSize))))) {
    page = history.error ? 1 : Math.max(1, Math.ceil((history.count ?? 0) / pageSize));
    history = await load(page);
  }
  const canCreate = bankReady && !balanceError && !active.error;
  const invalidAmount = params.erro === "valor" || params.erro === "invalid";
  const activeRows = active.data ?? [];
  const showPixFirst = activeRows.length > 0 || Boolean(active.error);

  const pixPanel = <section className="chronicle-widget" id="pix-ativos" tabIndex={-1} aria-labelledby="pix-ativos-title">
    <div className="chronicle-widget-header"><div><h2 id="pix-ativos-title">Pix disponíveis</h2>{activeRows.length > 0 && <p>{active.count ?? activeRows.length} aguardando pagamento. Depois de pagar, use “Atualizar saldo e Pix” para conferir a confirmação.</p>}</div></div>
    {active.error ? <ErrorNote retry>Não foi possível conferir os Pix gerados. Atualize antes de criar uma nova recarga.</ErrorNote>
      : activeRows.length === 0 ? <p className="queue-empty">Nenhum Pix válido aguardando pagamento.{canCreate && " Gere um código na seção Nova recarga."}</p>
      : <div className="bureau-active-pix">
        {(active.count ?? 0) > activeRows.length && <p className="form-microcopy">Mostrando os {activeRows.length} Pix mais recentes.</p>}
        {activeRows.map((row, index) => <details key={row.id} className="bureau-pix-card" open={index === 0}>
          <summary className="disclosure-button">Recarga de {formatCents(Number(row.amount_cents))} · até {formatDateTime(row.charge_expires_at!)}</summary>
          <div className="lv-pix">
            <PixQr value={row.pix_copy_paste!} label={`QR code do Pix da recarga de ${formatCents(Number(row.amount_cents))}`} />
            <div className="pix-box"><label htmlFor={`topup-pix-${row.id}`}>Pix copia e cola</label><textarea id={`topup-pix-${row.id}`} readOnly value={row.pix_copy_paste!} rows={3} /><div className="inline-actions"><CopyButton value={row.pix_copy_paste!} label="Copiar código Pix" /></div></div>
          </div>
        </details>)}
      </div>}
  </section>;
  const createForm = <form action={createStoreCreditTopup} className="bureau-topup-form"><fieldset disabled={!canCreate}>
      <legend className="screen-reader-only">Valor da nova recarga</legend>
      <label className="store-filter-field" htmlFor="topup-amount">Valor da recarga em reais<input id="topup-amount" name="amount" inputMode="decimal" autoComplete="off" required maxLength={20} placeholder="Ex.: 100,00" defaultValue="100,00" aria-invalid={invalidAmount || undefined} aria-describedby={invalidAmount ? "topup-error" : "topup-limits"} /></label>
      {invalidAmount ? <p id="topup-error" className="form-error" role="alert">{ERRORS.valor}</p> : <p id="topup-limits" className="form-microcopy">De R$ 50,00 a R$ 10.000,00.</p>}
      <PendingSubmit className="chronicle-button" data-primary pendingLabel="Gerando Pix…" disabled={!canCreate}><QrCode size={16} aria-hidden="true" /> Gerar Pix</PendingSubmit>
    </fieldset></form>;
  const createPanel = activeRows.length > 0
    ? <details className="chronicle-widget" open={invalidAmount || undefined}><summary id="recarregar" className="disclosure-button">Nova recarga</summary><p className="form-microcopy">Você já tem Pix disponível. Gere outro se precisar de uma recarga adicional.</p>{createForm}</details>
    : <section className="chronicle-widget" id="recarregar" tabIndex={-1} aria-labelledby="nova-recarga-title"><div className="chronicle-widget-header"><h2 id="nova-recarga-title">Nova recarga</h2></div>{createForm}</section>;

  return <div className="chronicle-page chronicle-queue store-list-page bureau-module bureau-recarga">
    <PageHeader title="Recarregar saldo" description="Use Pix para adicionar saldo às consultas de crédito." lead={<StoreCrumb parent="Histórico e extrato" href="/loja/consultas/historico">Recarga</StoreCrumb>} />
    <section className="chronicle-widget" aria-labelledby="saldo-atual">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 id="saldo-atual" className="text-sm font-bold">Saldo atual</h2><strong className="bureau-balance-value">{balanceError ? "—" : formatCents(Number(balance?.balance_cents ?? 0))}</strong></div><RetryButton label="Atualizar saldo e Pix" pendingLabel="Atualizando…" /></div>
      <p className="form-microcopy">O saldo fica disponível após a confirmação do pagamento.</p>
    </section>
    <nav className="bureau-nav" aria-label="Seções de recargas">
      {showPixFirst && <Link className="chronicle-button" href="#pix-ativos">Pix disponíveis</Link>}
      <Link className="chronicle-button" href="#recarregar">Nova recarga</Link>
      {!showPixFirst && <Link className="chronicle-button" href="#pix-ativos">Pix disponíveis</Link>}
      <Link className="chronicle-button" href="#historico-recargas">Histórico de recargas</Link>
    </nav>
    {params.pix && !active.error && <p className="info-banner" role="status">Pix gerado. {activeRows.length ? "Abra o código em Pix disponíveis para pagar." : "Confira a situação no histórico de recargas."}</p>}
    {params.erro && !invalidAmount && <div className="form-error" role="alert">{ERRORS[params.erro] ?? ERRORS.failed}</div>}
    {balanceError && <ErrorNote retry>Não foi possível consultar o saldo. A geração de uma nova recarga fica indisponível até os dados carregarem.</ErrorNote>}
    {!bankReady && <div className="info-banner">{preview ? "Demonstração: recargas e pagamentos estão desativados." : "A geração de Pix está indisponível no momento. Para recarregar, fale com a CredMaisPay."} <Link className="button-secondary" href="/loja/suporte?novo=1#novo">Falar com a CredMaisPay</Link></div>}
    <div className={`bureau-topup-grid ${styles.topupMain}`}>
      {showPixFirst ? <>{pixPanel}{createPanel}</> : <>{createPanel}{pixPanel}</>}
    </div>
    <section className="chronicle-widget" id="historico-recargas" tabIndex={-1}><div className="chronicle-widget-header"><div><h2>Histórico de recargas</h2>{!history.error && <p>{history.count ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, history.count)} de ${history.count} recargas` : "As recargas geradas e a situação de pagamento aparecem aqui."}</p>}</div></div>
      {history.error ? <ErrorNote retry>Não foi possível carregar as recargas.</ErrorNote> : <>{(history.data ?? []).length > 0 && <div className="queue-records overflow-x-auto"><table className="queue-table data-table store-cards"><thead><tr><th>Pedida em</th><th>Valor</th><th>Situação</th><th>Pagamento</th></tr></thead><tbody>{(history.data ?? []).map(row => { const status = bureauTopupState(row); return <tr key={row.id}><td data-label="Pedida em">{formatDateTime(row.created_at)}</td><td data-label="Valor"><strong>{formatCents(Number(row.amount_cents))}</strong></td><td data-label="Situação"><span className={`status-pill ${status.tone}`}>{status.label}</span></td><td data-label="Pagamento">{row.paid_at ? formatDateTime(row.paid_at) : "Não confirmado"}</td></tr>; })}</tbody></table></div>}<ListPagination page={page} count={history.count ?? 0} pageSize={pageSize} href={next => `/loja/consultas/recarga${next > 1 ? `?pagina=${next}` : ""}#historico-recargas`} label="Páginas das recargas" /></>}
    </section>
  </div>;
}
