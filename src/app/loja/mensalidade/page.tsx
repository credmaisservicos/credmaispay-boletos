import { ModalAction } from "@/components/modal-action";
import { PendingSubmit } from "@/components/pending-submit";
import Link from "next/link";
import QRCode from "qrcode";
import "./mensalidade.css";
import { CheckCircle2, Maximize2, QrCode, ReceiptText } from "lucide-react";
import { createStoreFeeCharge } from "@/app/actions/fees";
import { CopyButton } from "@/components/copy-button";
import { RetryButton } from "@/components/retry-button";
import { ErrorNote } from "@/components/ui";
import { FinanceHeading, FinanceSummary } from "@/components/finance-workspace";
import { redirect } from "next/navigation";
import { requireStore } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { FEE_STATUS, feeTitle, formatCents, formatDateTime, formatDay, isFutureInstant, todayInBrazil } from "@/lib/ui/labels";
import { addDays } from "@/lib/ui/dates";

const ERRORS: Record<string, string> = {
  verificacao: "Não foi possível confirmar o acesso da loja. Atualize a tela ou fale com a CredMaisPay.",
  "pix-not_configured": "A geração de Pix ainda não está ativa. Use o boleto informado pela CredMaisPay ou fale com a equipe.",
  "pix-failed": "Não foi possível gerar o Pix agora. Tente novamente em instantes.",
  "pix-not_open": "Esta mensalidade não está mais em aberto.",
};

/** Store view of the monthly fee CredMaisPay charges for using the system. */
export default async function StoreFeePage({ searchParams }: { searchParams: Promise<{ erro?: string; pix?: string; bloqueado?: string }> }) {
  const { client, storeId, blocked, billingCheckError, membership } = await requireStore(true);
  if (!storeCan(membership, "mensalidade_ler")) {
    // A blocked store sends every page here; staff without the finance profile get a message instead of a redirect loop.
    if (!blocked) redirect("/loja?permissao=1");
    return <div className="chronicle-page finance-module">
      <FinanceHeading chronicle title="Loja com acesso limitado" description="Financeiro · Mensalidade">
        <Link className="chronicle-button" href="/loja/suporte">Falar com a CredMaisPay</Link>
      </FinanceHeading>
      <section className="chronicle-widget"><h2>A taxa de adesão está em atraso</h2><p>Peça ao responsável da loja para conferir e pagar a taxa de adesão. O painel volta a funcionar assim que o pagamento for confirmado.</p></section>
    </div>;
  }
  const canPay = storeCan(membership, "mensalidade_pagar");
  const params = await searchParams;
  const today = todayInBrazil();
  const [{ data: fees, error }, { data: settings, error: settingsError }, { data: store }, { data: storeFees, error: storeFeesError }] = await Promise.all([
    client.from("store_fees").select("id, kind, reference_month, amount_cents, due_on, status, charge_id, pix_copy_paste, charge_expires_at, boleto_url, digitable_line, paid_at, created_at")
      .eq("store_id", storeId).order("due_on", { ascending: false }).limit(36),
    client.from("platform_settings").select("monthly_fee_cents, setup_fee_cents, trial_days, setup_block_days").eq("singleton", true).maybeSingle(),
    client.from("stores").select("billing_start_on").eq("id", storeId).maybeSingle(),
    client.rpc("store_effective_fees").maybeSingle<{ monthly_fee_cents: number | null }>(),
  ]);
  // The store's own monthly fee wins over the platform default (0 = exempt).
  const monthlyFee = storeFeesError ? null : storeFees?.monthly_fee_cents ?? (settingsError ? null : settings?.monthly_fee_cents) ?? null;
  const monthlyFeeCents = monthlyFee === null ? null : Number(monthlyFee);
  const open = (fees ?? []).filter((fee) => fee.status === "open").sort((first, second) => Number(second.kind === "setup") - Number(first.kind === "setup") || first.due_on.localeCompare(second.due_on));
  const openAmount = open.reduce((sum, fee) => sum + Number(fee.amount_cents), 0);
  const planUnavailable = settingsError || storeFeesError || monthlyFeeCents === null;
  // Fixed at registration (stores.billing_start_on); later changes to the free period do not move it.
  const billingStart: string | null = store?.billing_start_on ?? null;
  const toBrazilDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));
  // Same rule as the database: blocked after due date (or charge creation, if later) + grace days.
  const blockOn = (fee: { due_on: string; created_at: string }) => addDays([fee.due_on, toBrazilDay(fee.created_at)].sort().at(-1)!, Number(settings?.setup_block_days ?? 7) + 1);

  // Pix QR drawn on the server from the code Asaas returned; nothing is generated without a real charge.
  const qrs = new Map(await Promise.all(open.filter((fee) => fee.pix_copy_paste && isFutureInstant(fee.charge_expires_at)).map(async (fee) => [fee.id, await QRCode.toString(fee.pix_copy_paste!, { type: "svg", margin: 1, errorCorrectionLevel: "M" })] as const)));

  return <div className="chronicle-page finance-module mn-page">
    <FinanceHeading chronicle title="Mensalidade" backHref={blocked || billingCheckError ? undefined : "/loja/financeiro"} description="Pague a adesão e as mensalidades da unidade.">
      {open.length > 0 && <Link className="chronicle-button" data-primary href="#pagamentos">{blocked ? "Ver cobrança de adesão" : "Ver cobranças em aberto"}</Link>}
      {!blocked && !billingCheckError && <Link className="button-secondary" href="/loja/financeiro/projecao">Projetar pagamentos</Link>}
      <Link className="button-secondary" href="/loja/suporte?novo=1#novo">Falar com a CredMaisPay</Link>
    </FinanceHeading>
    {blocked && <div className="form-error mb-4" role="alert"><strong>Loja bloqueada:</strong> a taxa de adesão está em atraso. Pague abaixo para liberar novas propostas e vendas; o desbloqueio é automático após a confirmação do pagamento.</div>}
    {billingCheckError && params.erro !== "verificacao" && <div className="form-error mb-4" role="alert"><strong>Não foi possível confirmar o acesso da loja.</strong> As operações permanecem pausadas; atualize a tela ou fale com a CredMaisPay.</div>}
    {params.pix && <div className="info-banner" role="status">Pix gerado. Copie o código abaixo e pague pelo app do banco; a baixa é automática.</div>}
    {params.erro && ERRORS[params.erro] && <div className="form-error mb-4" role="alert">{ERRORS[params.erro]}</div>}
    {error && <ErrorNote retry>Não foi possível carregar as mensalidades.</ErrorNote>}
    <FinanceSummary label="Situação da mensalidade" metrics={[
      { label: "Total em aberto", value: error ? "—" : formatCents(openAmount), detail: error ? "Consulta indisponível" : `${open.length} cobrança(s) em aberto`, href: error ? undefined : "#pagamentos" },
      { label: "Acesso da unidade", value: billingCheckError ? "Indisponível" : blocked ? "Bloqueado" : "Liberado", detail: billingCheckError ? "Atualize para confirmar o acesso" : blocked ? "Aguardando confirmação da taxa de adesão" : "Acesso disponível conforme seu perfil" },
    ]} />

    <nav className="finance-sections" aria-label="Seções da mensalidade">
      <Link className="ob-chip" href="#pagamentos">Situação do pagamento</Link>
      <Link className="ob-chip" href="#historico">Histórico</Link>
      <Link className="ob-chip" href="#mn-plan-title">Seu plano</Link>
    </nav>
    <div className="mn-layout">
    <div className="mn-main" id="pagamentos">
    {open.length === 0 && !error && <section className="chronicle-widget mn-clear om-rise"><svg className="mn-check" viewBox="0 0 120 120" aria-hidden><circle cx="60" cy="60" r="52" pathLength="1000" className="om-draw" /><path d="M38 62 l15 15 l30 -32" pathLength="1000" className="om-draw" style={{ animationDelay: ".5s" }} /></svg><div><h2>{(fees ?? []).length === 0 && billingStart && billingStart > today ? "Período grátis" : "Tudo em dia"}</h2><p className="sale-complete-note !m-0"><CheckCircle2 size={16} aria-hidden /> {(fees ?? []).length === 0 && billingStart && billingStart > today ? `Período grátis até ${formatDay(billingStart)}. Nesse dia vencem a taxa de adesão e a primeira mensalidade.` : "Nenhuma cobrança em aberto."}</p><p className="ob-quiet">Quando vencer a próxima, ela aparece aqui com o QR code do Pix e a baixa é automática.</p></div></section>}
    {open.map((fee, index) => {
      const overdue = fee.due_on < today;
      const pixActive = Boolean(fee.pix_copy_paste) && isFutureInstant(fee.charge_expires_at);
      return <section key={fee.id} className={`chronicle-widget mn-invoice${index === 0 ? " mn-invoice-first" : ""}${overdue ? " mn-invoice-overdue" : ""}`}>
        <div className="chronicle-widget-header mn-invoice-header">
          <div><h2>{feeTitle(fee.kind, fee.reference_month)}</h2><p>Vencimento em {formatDay(fee.due_on)}</p></div>
          <div className="inline-actions">
            <span className={`status-pill ${overdue ? "status-declined" : "status-pending"}`}>{overdue ? "Em atraso" : "Em aberto"}</span>
            <Link className="row-subtle-link" href={"/loja/suporte?novo=1&mensalidade=" + fee.id + "#novo"}>Pedir ajuda</Link>
          </div>
        </div>
        <div className="chronicle-widget-value"><strong>{formatCents(Number(fee.amount_cents))}</strong>
          {fee.kind === "setup" && !blocked && <span className="mn-block-note">Sem pagamento, a loja é bloqueada em {formatDay(blockOn(fee))}.</span>}
        </div>
        {canPay && <div className="fee-pay">
          {pixActive ? <div className="pix-box mn-pix">
            {qrs.get(fee.id) && <figure className="mn-qr-wrap"><div className="mn-qr" role="img" aria-label="QR code do Pix da mensalidade" dangerouslySetInnerHTML={{ __html: qrs.get(fee.id)! }} /><figcaption>Aponte a câmera do app do banco</figcaption></figure>}
            <div className="mn-code">
              <label htmlFor={`fee-pix-${fee.id}`}>Pix copia e cola · {formatCents(Number(fee.amount_cents))}</label>
              <textarea id={`fee-pix-${fee.id}`} readOnly value={fee.pix_copy_paste!} rows={4} />
              <div className="chronicle-header-actions">
                <CopyButton value={fee.pix_copy_paste!} label="Copiar código Pix" className="button-primary mn-copy" />
                {qrs.get(fee.id) && <ModalAction label={<><Maximize2 size={16} aria-hidden /> Ampliar QR</>} title="QR do pagamento"
                  subtitle={`${feeTitle(fee.kind, fee.reference_month)} · ${formatCents(Number(fee.amount_cents))}`} triggerClassName="chronicle-button">
                  <figure className="mn-qr-wrap mn-qr-dialog">
                    <div className="mn-qr" role="img" aria-label="QR code do Pix da mensalidade" dangerouslySetInnerHTML={{ __html: qrs.get(fee.id)! }} />
                    <figcaption>Aponte a câmera do app do banco para o QR.</figcaption>
                  </figure>
                </ModalAction>}
                <RetryButton label="Verificar pagamento" pendingLabel="Verificando pagamento…" />
              </div>
              <small className="text-muted mn-wait"><span className="om-live" aria-hidden /> Aguardando confirmação do banco · válido até {formatDateTime(fee.charge_expires_at!)}</small>
              <small className="text-muted">No app do banco, entre em Pix › Pix copia e cola e cole o código. A baixa é automática.</small>
            </div>
          </div> : <form action={createStoreFeeCharge}>
            <input type="hidden" name="fee_id" value={fee.id} />
            <PendingSubmit className="button-primary" pendingLabel="Gerando Pix…"><QrCode size={14} aria-hidden /> {fee.charge_id ? "Gerar novo Pix" : "Pagar com Pix"}</PendingSubmit>
          </form>}
          {fee.boleto_url && <p className="mt-2 text-xs"><a className="table-link action-control" href={fee.boleto_url} target="_blank" rel="noreferrer"><ReceiptText size={12} className="mr-1 inline" />Abrir boleto</a>{fee.digitable_line ? <span className="ml-2 text-muted">{fee.digitable_line}</span> : null}</p>}
        </div>}
      </section>;
    })}

    <section id="historico" className="chronicle-widget om-rise">
      <div className="chronicle-widget-header"><div><h2>Histórico de cobranças</h2><p>{error ? "Histórico indisponível" : `${fees?.length ?? 0} registro(s) · até 36 cobranças`}</p></div></div>
      {(fees ?? []).length === 0 && !error && <p className="ob-ghost">Nenhuma cobrança ainda. Taxa de adesão e mensalidade começam no fim do período grátis e aparecem aqui, mês a mês.</p>}
      {(fees ?? []).length > 0 && <div className="overflow-x-auto"><table className="data-table store-cards min-w-[560px]">
        <thead><tr><th>Cobrança</th><th>Valor</th><th>Vencimento</th><th>Situação</th><th>Pago em</th></tr></thead>
        <tbody className="om-stagger">{fees!.map((fee) => {
          const status = FEE_STATUS[fee.status] ?? { label: fee.status, tone: "status-review" };
          const overdue = fee.status === "open" && fee.due_on < today;
          return <tr key={fee.id} id={"mensalidade-" + fee.id}>
            <td><strong>{feeTitle(fee.kind, fee.reference_month)}</strong></td>
            <td data-label="Valor" className="font-bold">{formatCents(Number(fee.amount_cents))}</td>
            <td data-label="Vencimento">{formatDay(fee.due_on)}</td>
            <td data-label="Situação"><span className={`status-pill ${overdue ? "status-declined" : status.tone}`}>{overdue ? "Em atraso" : status.label}</span></td>
            <td data-label="Pago em" className="text-muted">{fee.paid_at ? formatDateTime(fee.paid_at) : "—"}
              {fee.kind === "monthly" && fee.status === "paid" && fee.paid_at && <a className="row-subtle-link" href={`/loja/mensalidade/${fee.id}/recibo?unidade=${storeId}`} download>Recibo em PDF</a>}
              <Link className="row-subtle-link" href={"/loja/suporte?novo=1&mensalidade=" + fee.id + "#novo"}>Pedir ajuda</Link></td>
          </tr>;
        })}</tbody>
      </table></div>}
    </section>
    <p className="text-sm">Dúvida sobre a cobrança? <Link className="table-link" href="/loja/suporte">Falar com a CredMaisPay</Link></p>
    </div>
    <aside className="mn-side">
    <section className="chronicle-widget om-rise" aria-labelledby="mn-plan-title"><h2 id="mn-plan-title">Seu plano</h2>
      <dl className="mn-plan om-stagger">
        <div><dt>Mensalidade</dt><dd>{monthlyFeeCents === null ? "—" : monthlyFeeCents > 0 ? formatCents(monthlyFeeCents) : "Isenta"}</dd></div>
        <div><dt>Adesão (uma vez)</dt><dd>{settings ? formatCents(Number(settings.setup_fee_cents)) : "—"}</dd></div>
        <div><dt>Cobrança desde</dt><dd>{billingStart ? formatDay(billingStart) : "—"}</dd></div>
        <div><dt>Período grátis</dt><dd>{settings ? `${Number(settings.trial_days)} dias` : "—"}</dd></div>
      </dl>
      {planUnavailable && <ErrorNote retry>Não foi possível confirmar todas as condições do plano.</ErrorNote>}
      <Link className="ob-chip" href="/loja/tutorial/mensalidade">Guia da mensalidade</Link>
    </section>
    {!error && (fees ?? []).length > 0 && <section className="chronicle-widget om-rise" aria-labelledby="fee-months-title"><h2 id="fee-months-title">Últimas cobranças</h2>
      <ol className="fee-months om-stagger">{[...(fees ?? [])].sort((a, b) => a.due_on.localeCompare(b.due_on)).slice(-12).map((fee) => { const state = fee.status === "paid" ? "is-paid" : fee.due_on < today ? "is-late" : "is-open"; return <li key={fee.id} className={state} title={`${formatCents(Number(fee.amount_cents))} · vence ${formatDay(fee.due_on)}`}>
        <small>{fee.kind === "setup" ? "Adesão" : `${(fee.reference_month ?? fee.due_on).slice(5, 7)}/${(fee.reference_month ?? fee.due_on).slice(2, 4)}`}</small><strong>{formatCents(Number(fee.amount_cents))}</strong><span>{state === "is-paid" ? "Paga" : state === "is-late" ? "Em atraso" : "Em aberto"}</span>
      </li>; })}</ol>
    </section>}
    </aside>
    </div>
  </div>;
}
