import Link from "next/link";
import QRCode from "qrcode";
import { AlertTriangle, BadgeCheck, CheckCircle2, ChevronRight, FolderOpen, Gift, Hand, Megaphone, FileSignature, Headset, PartyPopper, RefreshCcw, ShoppingBag, Wallet } from "lucide-react";
import { customerRpc, customerToken, requireCustomerOverview, openItems, proofPendingSales, recentPayments } from "@/lib/customer/session";
import { loadSalePayoff } from "@/lib/bank/payoff-charge";
import { maskCpf } from "@/lib/ui/masks";
import { Progress } from "../progress";
import { Proposals } from "../proposals";
import { AgreementOffers } from "../agreement-offers";
import { InstallApp } from "../../install-app";
import { daysLate, dayShort, money } from "../format";
import { PayCard } from "../pay-card";

/** Customer home: balance, what to pay first, everything payable now, quick actions and purchases. */
export default async function CustomerHomePage({ searchParams }: { searchParams: Promise<{ acordo?: string; oferta?: string }> }) {
  const overview = await requireCustomerOverview();
  // Demo mode has no token: the RPCs below then return null and the page uses only the overview.
  const token = (await customerToken())!;
  const { acordo: answered, oferta: offerResult } = await searchParams;
  const announcements = (await customerRpc<{ id: string; title: string; tone: string }[]>("customer_announcements_list", { p_token: token })) ?? [];
  // Offer granted by the credit team; null without a session (demo mode) or without an active grant.
  const preapproval = await customerRpc<{ amount_cents: number; max_installments: number | null; valid_until: string } | null>("customer_preapproval", { p_token: token });
  // "Mostre na loja": the QR holds only the CPF digits, which the store scans or types in its CPF lookup.
  const preapprovalQr = preapproval ? await QRCode.toString(overview.cpf, { type: "svg", margin: 1, errorCorrectionLevel: "M" }).catch(() => null) : null;
  const referralBenefit = token ? await customerRpc<string>("public_referral_program", {}) : null;
  const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: "America/Sao_Paulo" }).format(new Date()));
  const greeting = hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";
  const items = openItems(overview);
  const late = items.filter((item) => item.late);
  const openTotal = items.reduce((sum, item) => sum + Number(item.amount_cents), 0);
  const payoffSales = [...new Set(items.filter((item) => item.purchase.status === "active").map((item) => item.purchase.sale_id))];
  const pendingContracts = overview.purchases.filter((purchase) => purchase.contract?.status === "pending");
  const firstName = overview.name?.split(" ")[0] ?? "cliente";
  const next = items.find((item) => !item.late && item.label !== "Entrada");
  const active = overview.purchases.filter((purchase) => purchase.status !== "cancelled");
  // "Quitar tudo hoje": the real payoff of each active purchase (future installments without the add-on) plus what
  // a payoff does not cover (entries, agreement installments).
  const payoffs = token ? (await Promise.all(payoffSales.map((saleId) => loadSalePayoff(token, saleId)))).filter((payoff) => payoff !== null) : [];
  const payoffBySale = new Map(payoffs.map((payoff) => [payoff.sale_id, payoff]));
  const payoffTotal = items.reduce((sum, item) => sum + (item.number && payoffBySale.has(item.purchase.sale_id) ? 0 : Number(item.amount_cents)), 0)
    + payoffs.reduce((sum, payoff) => sum + Number(payoff.amount_cents), 0);
  const payoffDiscount = Math.max(0, openTotal - payoffTotal);
  const proofPending = proofPendingSales(overview);
  const received = recentPayments(overview);

  return <>
    <section className="capp-hero">
      <p className="capp-hero-hello">{greeting}, {firstName} <Hand size={18} className="inline" aria-hidden /></p>
      <span>Total em aberto</span>
      <strong>{money(openTotal)}</strong>
      <div className="capp-hero-meta">
        <div><small>Próximo vencimento</small><b>{next ? dayShort(next.due_on) : "—"}</b></div>
        <div><small>Parcelas em aberto</small><b>{items.length}</b></div>
        <div><small>Compras</small><b>{active.length}</b></div>
      </div>
    </section>

    <nav className="capp-quick" aria-label="Atalhos">
      <a href="#pagar"><span><Wallet size={20} /></span>Pagar</a>
      <Link href="/cliente/documentos"><span><FolderOpen size={20} aria-hidden /></span>Documentos</Link>
      <Link href="/cliente/atendimento?assunto=renegociacao"><span><RefreshCcw size={20} /></span>Renegociar</Link>
      <Link href="/cliente/atendimento"><span><Headset size={20} /></span>Ajuda</Link>
    </nav>

    {received.length > 0 && <p className="capp-toast is-good" role="status"><CheckCircle2 size={16} className="inline" aria-hidden /> Pagamento recebido: {received.map((item) => item.label).join(", ")}. Obrigado!</p>}
    {late.length > 0 && <Link href={`/cliente/compras/${late[0].purchase.sale_id}`} className="capp-alert"><AlertTriangle size={20} /><span><strong>{late.length} parcela{late.length === 1 ? "" : "s"} em atraso</strong><small>Pague para evitar novos encargos ou peça um acordo.</small></span><ChevronRight size={18} /></Link>}
    {pendingContracts.map((purchase) => <Link key={purchase.sale_id} href={`/cliente/compras/${purchase.sale_id}#contrato`} className="capp-alert is-info"><FileSignature size={20} /><span><strong>Contrato aguardando seu aceite</strong><small>{purchase.product}</small></span><ChevronRight size={18} /></Link>)}

    {announcements[0] && <Link href="/cliente/avisos" className={`capp-notice capp-notice-link is-${announcements[0].tone}`}><Megaphone size={18} /><div><strong>{announcements[0].title}</strong><small>Toque para ler{announcements.length > 1 ? ` · mais ${announcements.length - 1} aviso(s)` : ""}</small></div></Link>}
    {answered === "accepted" && <p className="capp-toast is-good" role="status">Acordo aceito! A CredMaisPay vai confirmar e os novos boletos aparecem aqui.</p>}
    {answered === "rejected" && <p className="capp-toast is-good" role="status">Proposta recusada. Se quiser outra condição, fale com o Atendimento.</p>}
    {answered === "expired" && <p className="capp-toast is-bad" role="alert">Esta proposta não está mais disponível.</p>}
    {preapproval && <section className="capp-card capp-preapproval" id="pre-aprovado">
      <div className="capp-card-head"><BadgeCheck size={18} /><h2>Mostre na loja</h2></div>
      <p className="capp-big">{money(Number(preapproval.amount_cents))}</p>
      <p className="capp-muted">Pré-aprovado para comprar no crediário das lojas parceiras{preapproval.max_installments ? `, em até ${preapproval.max_installments}x` : ""}. Válido até {preapproval.valid_until.slice(8, 10)}/{preapproval.valid_until.slice(5, 7)}/{preapproval.valid_until.slice(0, 4)}. A compra ainda passa pela análise.</p>
      <details className="capp-preapproval-code">
        <summary>Mostrar código para a loja</summary>
        {preapprovalQr && <div className="capp-preapproval-qr" role="img" aria-label="QR code com o seu CPF" dangerouslySetInnerHTML={{ __html: preapprovalQr }} />}
        <p className="capp-muted">A loja lê o QR code ou digita o seu CPF na consulta: <strong>{maskCpf(overview.cpf)}</strong></p>
      </details>
      <Link className="capp-button is-secondary" href="/cliente/lojas">Ver lojas parceiras</Link>
    </section>}
    <Proposals token={token} />
    <AgreementOffers token={token} result={offerResult} />
    {referralBenefit && <Link href="/cliente/indique" className="capp-alert is-info"><Gift size={20} /><span><strong>Indique e ganhe</strong><small>{referralBenefit}</small></span><ChevronRight size={18} /></Link>}
    <InstallApp />

    {items.length > 1 && <section className="capp-card capp-payoff">
      <div className="capp-card-head"><h2>Quitar tudo hoje</h2></div>
      <p className="capp-big">{money(payoffTotal)}</p>
      <p className="capp-muted">{payoffDiscount > 0
        ? `Com desconto de ${money(payoffDiscount)} sobre ${money(openTotal)}: as parcelas que ainda vão vencer saem sem o acréscimo, e as atrasadas entram com multa e juros.`
        : "Soma de tudo o que está em aberto, com o valor atualizado das parcelas atrasadas."}</p>
      <Link className="capp-button is-secondary" href={payoffSales.length === 1 ? `/cliente/compras/${payoffSales[0]}#quitacao` : "/cliente/compras"}>{payoffSales.length === 1 ? "Quitar esta compra" : "Escolher a compra para quitar"}</Link>
    </section>}
    <section className="capp-section" id="pagar">
      <div className="capp-section-head"><h2>Para pagar</h2>{items.length > 0 && <span className="capp-muted">pague qualquer uma, quando quiser</span>}</div>
      {items.length === 0 && <div className="capp-empty"><span><PartyPopper size={30} aria-hidden /></span><strong>Tudo em dia!</strong><small>Você não tem parcelas em aberto.</small></div>}
      {items.map((item, index) => <PayCard key={item.key} highlight={index === 0} title={item.label} subtitle={item.purchase.product}
        due_on={item.due_on} amount_cents={item.amount_cents} state={item.late ? "late" : "open"} lateDays={item.late ? daysLate(item.due_on, overview.today) : undefined}
        boleto_url={item.boleto_url} digitable_line={item.digitable_line} pix={item.pix} today={overview.today} pixFor={item.number ? { saleId: item.purchase.sale_id, number: item.number } : item.agreementNumber ? { saleId: item.purchase.sale_id, number: item.agreementNumber, agreement: true } : undefined}
        saleId={item.purchase.sale_id} proofPending={proofPending.has(item.purchase.sale_id)}
        lateCharges={item.late && item.original_cents !== undefined && item.amount_cents > item.original_cents ? { original_cents: item.original_cents, fee_bps: overview.late_fee_bps, interest_bps: overview.late_interest_monthly_bps } : undefined} />)}
    </section>

    <section className="capp-section">
      <div className="capp-section-head"><h2>Minhas compras</h2><Link href="/cliente/compras">Ver todas</Link></div>
      {overview.purchases.length === 0 && <p className="capp-muted">Nenhuma compra no crediário ainda.</p>}
      {overview.purchases.slice(0, 3).map((purchase) => {
        const paid = purchase.installments.filter((item) => item.status === "paid").length;
        const lateCount = purchase.installments.filter((item) => item.status !== "paid" && item.status !== "cancelled" && !item.renegotiated && item.due_on < overview.today).length;
        const done = paid === purchase.installment_count;
        return <Link key={purchase.sale_id} href={`/cliente/compras/${purchase.sale_id}`} className="capp-row">
          <span className="capp-row-icon"><ShoppingBag size={18} /></span>
          <span className="capp-row-main"><strong>{purchase.product}</strong><small>{purchase.store} · {paid} de {purchase.installment_count} pagas</small>
            <Progress value={paid} max={purchase.installment_count} text={`${paid} de ${purchase.installment_count} pagas`} /></span>
          <span className={`capp-pill ${purchase.status === "cancelled" ? "" : lateCount ? "is-bad" : done ? "is-good" : "is-info"}`}>{purchase.status === "cancelled" ? "Cancelada" : lateCount ? "Atraso" : done ? "Quitada" : "Em dia"}</span>
        </Link>;
      })}
    </section>
  </>;
}
