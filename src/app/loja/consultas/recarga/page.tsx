import Link from "next/link";
import { QrCode } from "lucide-react";
import { createStoreCreditTopup } from "@/app/actions/bureau";
import { CopyButton } from "@/components/copy-button";
import { PixQr } from "@/components/billing/pix-qr";
import { ErrorNote } from "@/components/ui";
import { PendingSubmit } from "@/components/pending-submit";
import { RetryButton } from "@/components/retry-button";
import { ListPagination } from "@/components/list-pagination";
import { requireStoreCan } from "@/lib/store/context";
import { storeListPage } from "@/lib/store/list-filters";
import { bureauTopupState } from "@/lib/bureau/store-filters";
import { getBankConfig } from "@/lib/bank/asaas";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isPreviewMode } from "@/lib/preview/client";
import { formatCents, formatDateTime } from "@/lib/ui/labels";

const ERRORS: Record<string, string> = {
  valor: "Informe um valor de R$ 50,00 a R$ 10.000,00.", invalid: "Informe um valor de R$ 50,00 a R$ 10.000,00.",
  not_configured: "A geração de Pix está indisponível. Fale com a CredMaisPay.",
  failed: "Não foi possível gerar o Pix agora. Confira os Pix disponíveis abaixo antes de tentar novamente.",
};

/** Read-only lists remain available when Pix generation is unavailable. Only the finance role creates a top-up. */
export default async function StoreBureauTopupPage({ searchParams }: { searchParams: Promise<{ erro?: string; pix?: string; pagina?: string }> }) {
  const { client, storeId } = await requireStoreCan(["financeiro", "consultas"]);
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

  return <div className="page-content store-list-page store-bureau store-bureau-topups ob-page lv-page">
    <div className="ob-hello"><div><p>Consultas de crédito · Pix de R$ 50,00 a R$ 10.000,00 · {active.error ? "Pix ativos indisponíveis" : `${active.count ?? 0} Pix aguardando pagamento`}</p><h1>Recarregar saldo</h1></div><div className="ob-acts"><RetryButton label="Atualizar situação" pendingLabel="Atualizando…" /><Link className="ob-btn" href="/loja/consultas/historico">Histórico e extrato</Link><Link className="ob-btn" href="/loja/consultas/precos">Ver preços</Link></div></div>
    <section className="ob-card ob-dark" aria-label="Saldo atual"><p className="ob-label">Saldo atual</p><strong className="lv-balance">{balanceError ? "—" : formatCents(Number(balance?.balance_cents ?? 0))}</strong><p className="ob-quiet">Recargas de R$ 50,00 a R$ 10.000,00 por Pix. O saldo muda só depois da confirmação do pagamento.</p></section>
    <nav className="ob-chips" aria-label="Seções de recargas"><Link className="ob-chip" href="#pix-ativos">Pix disponíveis</Link><Link className="ob-chip" href="#recarregar">Nova recarga</Link><Link className="ob-chip" href="#historico-recargas">Histórico de recargas</Link></nav>
    {params.pix && <div className="info-banner" role="status">Pix gerado. Confira os códigos disponíveis abaixo. O saldo muda somente após a confirmação do pagamento.</div>}
    {params.erro && <div className="form-error" role="alert">{ERRORS[params.erro] ?? ERRORS.failed}</div>}
    {balanceError && <ErrorNote retry>Não foi possível consultar o saldo. A geração de uma nova recarga fica indisponível até os dados carregarem.</ErrorNote>}
    {!bankReady && <div className="info-banner">{preview ? "Demonstração: recargas e pagamentos estão desativados." : "A geração de Pix está indisponível no momento. Para recarregar, fale com a CredMaisPay."} <Link className="button-secondary" href="/loja/suporte#novo">Falar com a CredMaisPay</Link></div>}
    <div className="lv-split">
    <section className="panel" id="pix-ativos"><div className="panel-header"><div><h2>Pix disponíveis</h2><p>{active.error ? "Consulta indisponível" : `${active.count ?? 0} Pix válido(s). Mostrando até os 10 mais recentes, independentemente da página do histórico.`}</p></div></div>
      {active.error ? <ErrorNote retry>Não foi possível conferir os Pix já gerados. Atualize antes de criar uma nova recarga.</ErrorNote> : (active.data ?? []).length === 0 ? <p className="empty-state">Nenhum Pix válido aguardando pagamento. Você pode gerar uma recarga abaixo quando o serviço estiver disponível.</p> : <div className="bureau-active-pix">{(active.data ?? []).map(row => <article key={row.id} className="bureau-pix-card"><h3>Recarga de {formatCents(Number(row.amount_cents))}</h3><div className="lv-pix"><PixQr value={row.pix_copy_paste!} label={`QR code do Pix da recarga de ${formatCents(Number(row.amount_cents))}`} /><div className="pix-box"><label htmlFor={`topup-pix-${row.id}`}>Pix copia e cola</label><textarea id={`topup-pix-${row.id}`} readOnly value={row.pix_copy_paste!} rows={3} /><div className="inline-actions"><CopyButton value={row.pix_copy_paste!} label="Copiar código Pix" /><small>Válido até {formatDateTime(row.charge_expires_at!)}</small></div></div></div><p className="form-microcopy">Após pagar no app do banco, use “Atualizar situação” para conferir a confirmação. Não gere outro Pix para repetir o mesmo pagamento.</p></article>)}</div>}
    </section>
    <section className="ob-card" id="recarregar"><h2>Nova recarga</h2><p>Gerar um código não adiciona saldo. O valor é creditado após a confirmação do pagamento.</p>
      <form action={createStoreCreditTopup} className="bureau-topup-form"><fieldset disabled={!canCreate}><legend className="screen-reader-only">Valor da nova recarga</legend><label className="store-filter-field" htmlFor="topup-amount">Valor da recarga em reais<input id="topup-amount" name="amount" inputMode="decimal" autoComplete="off" required maxLength={20} placeholder="Ex.: 100,00" defaultValue="100,00" aria-describedby="topup-limits" /></label><p id="topup-limits" className="form-microcopy">Mínimo R$ 50,00 · máximo R$ 10.000,00.</p><PendingSubmit className="button-primary" pendingLabel="Gerando Pix…" disabled={!canCreate}><QrCode size={16} aria-hidden="true" /> Gerar Pix da recarga</PendingSubmit></fieldset></form>
    </section>
    </div>
    <section className="panel" id="historico-recargas"><div className="panel-header"><div><h2>Histórico de recargas</h2><p>{history.error ? "Histórico indisponível" : history.count ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, history.count)} de ${history.count} recarga(s)` : "Nenhuma recarga registrada."}</p></div></div>
      {history.error ? <ErrorNote retry>Não foi possível carregar as recargas.</ErrorNote> : <>{(history.data ?? []).length > 0 && <div className="overflow-x-auto"><table className="data-table store-cards"><thead><tr><th>Pedida em</th><th>Valor</th><th>Situação</th><th>Pagamento</th></tr></thead><tbody>{(history.data ?? []).map(row => { const status = bureauTopupState(row); return <tr key={row.id}><td data-label="Pedida em">{formatDateTime(row.created_at)}</td><td data-label="Valor"><strong>{formatCents(Number(row.amount_cents))}</strong></td><td data-label="Situação"><span className={`status-pill ${status.tone}`}>{status.label}</span></td><td data-label="Pagamento">{row.paid_at ? formatDateTime(row.paid_at) : "Não confirmado"}</td></tr>; })}</tbody></table></div>}<ListPagination page={page} count={history.count ?? 0} pageSize={pageSize} href={next => `/loja/consultas/recarga${next > 1 ? `?pagina=${next}` : ""}#historico-recargas`} label="Páginas das recargas" /></>}
    </section>
  </div>;
}
