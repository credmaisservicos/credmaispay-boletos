import Link from "next/link";
import QRCode from "qrcode";
import { AlertTriangle, ArrowUpRight, BadgeCheck, CheckCircle2, ChevronRight, FileSignature, Gift, Headset, Megaphone, ReceiptText, RefreshCcw, ShoppingBag, Wallet } from "lucide-react";
import { customerRpc, customerToken, requireCustomerOverview, openItems, recentPayments } from "@/lib/customer/session";
import { customerMonthSummary, paymentHref } from "@/lib/customer/payments";
import { maskCpf } from "@/lib/ui/masks";
import { Progress } from "../progress";
import { Proposals } from "../proposals";
import { AgreementOffers } from "../agreement-offers";
import { dayShort, money } from "../format";
import { SensitiveText } from "../sensitive-text";

export default async function CustomerHomePage({ searchParams }: { searchParams: Promise<{ acordo?: string; oferta?: string }> }) {
  const overview = await requireCustomerOverview();
  const token = await customerToken();
  const [{ acordo: answered, oferta: offerResult }, announcements, preapproval, referralBenefit] = await Promise.all([
    searchParams,
    token ? customerRpc<{ id: string; title: string; tone: string }[]>("customer_announcements_list", { p_token: token }) : null,
    token ? customerRpc<{ amount_cents: number; max_installments: number | null; valid_until: string }>("customer_preapproval", { p_token: token }) : null,
    token ? customerRpc<string>("public_referral_program", {}) : null,
  ]);
  const preapprovalQr = preapproval ? await QRCode.toString(overview.cpf, { type: "svg", margin: 1, errorCorrectionLevel: "M" }).catch(() => null) : null;
  const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: "America/Sao_Paulo" }).format(new Date()));
  const greeting = hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";
  const items = openItems(overview);
  const late = items.filter((item) => item.late);
  const featured = late[0] ?? items[0];
  const month = customerMonthSummary(overview, items);
  const pendingContracts = overview.purchases.filter((purchase) => purchase.status !== "cancelled" && purchase.contract?.status === "pending");
  const requests = overview.requests.filter((request) => request.status === "open" || request.status === "answered")
    .sort((a, b) => (b.responded_at ?? b.created_at).localeCompare(a.responded_at ?? a.created_at));
  const received = recentPayments(overview);
  const purchases = [...overview.purchases].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 3);

  return <>
    <div className="capp-home-heading"><p>{greeting}, {overview.name?.split(" ")[0] || "cliente"}</p><h1>Seu crediário, em dia.</h1></div>
    <section className={`capp-home-hero${featured ? "" : " is-clear"}`} aria-label="Pagamento prioritário">
      {featured ? <>
        <div className="capp-hero-eyebrow"><span>{featured.late ? "Vamos colocar em dia?" : featured.label === "Entrada" ? "Sua entrada" : "Seu próximo pagamento"}</span><Wallet size={21} aria-hidden /></div>
        <strong className="sensitive-value capp-home-hero-amount">{money(Number(featured.amount_cents))}</strong>
        <span className="capp-home-hero-detail">{featured.purchase.store} · {featured.label}</span>
        <div className="capp-hero-bottom"><span>{featured.late ? "Venceu" : "Vence"} em {dayShort(featured.due_on)}</span><Link href={paymentHref(featured)} className="capp-home-hero-cta">Pagar <ArrowUpRight size={18} aria-hidden /></Link></div>
      </> : <>
        <CheckCircle2 size={27} aria-hidden /><span className="capp-home-hero-label">Seu crediário</span><strong className="capp-home-hero-amount">Tudo em dia!</strong>
        <span className="capp-home-hero-detail">Você não tem pagamentos em aberto.</span><Link href="/cliente/compras" className="capp-home-hero-cta">Ver minhas compras <ChevronRight size={17} aria-hidden /></Link>
      </>}
    </section>
    <nav className="capp-quick" aria-label="Acesso rápido">
      <Link href="/cliente/pagamentos"><span><Wallet size={22} aria-hidden /></span>Parcelas</Link>
      <Link href="/cliente/pagamentos?status=pagos"><span><ReceiptText size={22} aria-hidden /></span>Recibos</Link>
      <Link href="/cliente/atendimento?assunto=renegociacao"><span><RefreshCcw size={22} aria-hidden /></span>Renegociar</Link>
      <Link href="/cliente/atendimento"><span><Headset size={22} aria-hidden /></span>Ajuda</Link>
    </nav>

    {received.length > 0 && <p className="capp-toast is-good" role="status"><CheckCircle2 size={17} aria-hidden /> Pagamento recebido: {received.map((item) => item.label).join(", ")}.</p>}
    {(late.length > 0 || pendingContracts.length > 0 || requests.length > 0) && <section className="capp-section">
      <div className="capp-section-head"><h2>Precisa da sua atenção</h2></div>
      {late.length > 0 && <Link href="/cliente/pagamentos?status=atraso" className="capp-alert"><AlertTriangle size={20} aria-hidden /><span><strong>{late.length} pagamento{late.length === 1 ? "" : "s"} em atraso</strong><small>Veja os valores atualizados ou peça um acordo.</small></span><ChevronRight size={17} aria-hidden /></Link>}
      {pendingContracts.map((purchase) => <Link key={purchase.sale_id} href={`/cliente/compras/${purchase.sale_id}#contrato`} className="capp-alert is-info"><FileSignature size={20} aria-hidden /><span><strong>Contrato para assinar</strong><small>{purchase.product}</small></span><ChevronRight size={17} aria-hidden /></Link>)}
      {requests.length > 0 && <Link href="/cliente/atendimento#pedidos" className="capp-row"><span className="capp-row-icon"><Headset size={20} aria-hidden /></span><span className="capp-row-main"><strong>{requests.some((request) => request.status === "answered") ? "Seu atendimento tem resposta" : "Estamos acompanhando seu pedido"}</strong><small>{requests.length} pedido{requests.length === 1 ? "" : "s"} em acompanhamento</small></span><ChevronRight size={17} aria-hidden /></Link>}
    </section>}

    {answered === "accepted" && <p className="capp-toast is-good" role="status">Acordo aceito! A CredMaisPay vai confirmar e os novos boletos aparecem aqui.</p>}
    {answered === "rejected" && <p className="capp-toast is-good" role="status">Proposta recusada. Se quiser outra condição, fale com o Atendimento.</p>}
    {answered === "expired" && <p className="capp-toast is-bad" role="alert">Esta proposta não está mais disponível.</p>}
    <Proposals token={token} /><AgreementOffers token={token} result={offerResult} />

    <section className="capp-section">
      <div className="capp-section-head"><div><h2>Seu mês em números</h2><p className="capp-muted capp-month-label">{month.label}</p></div><Link href="/cliente/pagamentos">Ver tudo <ChevronRight size={14} aria-hidden /></Link></div>
      <div className="capp-month-summary">
        <Link href={`/cliente/pagamentos?status=pagos&periodo=${month.period}`}><span className="capp-stat-icon is-good"><CheckCircle2 size={17} aria-hidden /></span><small>Pago no mês</small><strong className="sensitive-value">{money(month.paid)}</strong></Link>
        <Link href={`/cliente/pagamentos?status=aberto&periodo=${month.period}`}><span className="capp-stat-icon"><Wallet size={17} aria-hidden /></span><small>A vencer no mês</small><strong className="sensitive-value">{money(month.upcoming)}</strong></Link>
        <Link href="/cliente/pagamentos?status=atraso"><span className={`capp-stat-icon${month.overdue ? " is-bad" : ""}`}><ReceiptText size={17} aria-hidden /></span><small>Total em atraso</small><strong className="sensitive-value">{money(month.overdue)}</strong></Link>
      </div>
    </section>

    <section className="capp-section capp-home-purchases">
      <div className="capp-section-head"><h2>Suas compras</h2><Link href="/cliente/compras">Ver todas <ChevronRight size={14} aria-hidden /></Link></div>
      {!purchases.length && <div className="capp-empty"><span><ShoppingBag size={26} aria-hidden /></span><strong>Sua próxima conquista começa aqui</strong><small>Quando fizer uma compra, acompanhe tudo por aqui.</small><Link href="/cliente/lojas" className="capp-button is-secondary">Conhecer lojas parceiras</Link></div>}
      <div className="capp-list">{purchases.map((purchase) => {
        const pending = items.filter((item) => item.purchase.sale_id === purchase.sale_id);
        const agreement = purchase.agreement?.status === "active" || purchase.agreement?.status === "completed";
        const installments = agreement ? purchase.agreement!.installments : purchase.installments;
        const paid = installments.filter((item) => item.status === "paid").length;
        const cancelled = purchase.status === "cancelled";
        return <Link key={purchase.sale_id} href={`/cliente/compras/${purchase.sale_id}`} className="capp-row capp-home-purchase-row">
          <span className="capp-row-icon"><ShoppingBag size={21} aria-hidden /></span><span className="capp-row-main"><strong>{purchase.product}</strong><small>{purchase.store} · {paid} de {installments.length} {agreement ? "pagamentos do acordo" : "parcelas"} pagos</small><Progress value={paid} max={installments.length} text={`${paid} de ${installments.length} ${agreement ? "pagamentos do acordo" : "parcelas"} pagos`} /></span>
          <span className="capp-purchase-end"><span className={`capp-pill ${cancelled ? "" : pending.some((item) => item.late) ? "is-bad" : "is-good"}`}>{cancelled ? "Cancelada" : pending.some((item) => item.late) ? "Em atraso" : pending.length ? "Em dia" : "Quitada"}</span><ChevronRight size={16} aria-hidden /></span>
        </Link>;
      })}</div>
    </section>

    {announcements?.[0] && <Link href="/cliente/avisos" className={`capp-notice capp-notice-link is-${announcements[0].tone}`}><Megaphone size={19} aria-hidden /><div><strong><SensitiveText>{announcements[0].title}</SensitiveText></strong><small>Ver aviso{announcements.length > 1 ? ` e mais ${announcements.length - 1}` : ""}</small></div></Link>}
    {preapproval && <section className="capp-card capp-preapproval" id="pre-aprovado">
      <div className="capp-card-head"><BadgeCheck size={18} aria-hidden /><h2>Mostre na loja</h2></div><p className="capp-big"><span className="sensitive-value">{money(Number(preapproval.amount_cents))}</span></p>
      <p className="capp-muted">Pré-aprovado para comprar nas lojas parceiras{preapproval.max_installments ? `, em até ${preapproval.max_installments}x` : ""}. Válido até {dayShort(preapproval.valid_until.slice(0, 10))}. A compra ainda passa pela análise.</p>
      <details className="capp-preapproval-code"><summary>Mostrar código para a loja</summary>{preapprovalQr && <div className="capp-preapproval-qr" role="img" aria-label="QR code com o seu CPF" dangerouslySetInnerHTML={{ __html: preapprovalQr }} />}<p className="capp-muted">A loja lê o QR code ou consulta o CPF: <strong>{maskCpf(overview.cpf)}</strong></p></details>
      <Link className="capp-button is-secondary" href="/cliente/lojas">Ver lojas parceiras</Link>
    </section>}
    {referralBenefit && <Link href="/cliente/indique" className="capp-alert is-info"><Gift size={20} aria-hidden /><span><strong>Indique e ganhe</strong><small><SensitiveText>{referralBenefit}</SensitiveText></small></span><ChevronRight size={18} aria-hidden /></Link>}
  </>;
}
