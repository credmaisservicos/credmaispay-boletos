import Link from "next/link";
import { AlertTriangle, BadgeCheck, ChevronRight, Gift, Megaphone, FileSignature, Headset, ReceiptText, RefreshCcw, ShoppingBag, Wallet } from "lucide-react";
import { customerRpc, customerToken, requireCustomerOverview, openItems } from "@/lib/customer/session";
import { Proposals } from "../proposals";
import { InstallApp } from "../../install-app";
import { daysLate, dayShort, money } from "../format";
import { PayCard } from "../pay-card";

/** Customer home: balance, what to pay first, everything payable now, quick actions and purchases. */
export default async function CustomerHomePage({ searchParams }: { searchParams: Promise<{ acordo?: string }> }) {
  const overview = await requireCustomerOverview();
  const token = (await customerToken())!;
  const answered = (await searchParams).acordo;
  const announcements = (await customerRpc<{ id: string; title: string; tone: string }[]>("customer_announcements_list", { p_token: token })) ?? [];
  // Offer granted by the credit team; null without a session (demo mode) or without an active grant.
  const preapproval = await customerRpc<{ amount_cents: number; valid_until: string } | null>("customer_preapproval", { p_token: token });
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

  return <>
    <section className="capp-hero">
      <p className="capp-hero-hello">{greeting}, {firstName} 👋</p>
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
      <a href="#pagar"><span><ReceiptText size={20} /></span>Boleto</a>
      <Link href="/cliente/atendimento?assunto=renegociacao"><span><RefreshCcw size={20} /></span>Renegociar</Link>
      <Link href="/cliente/atendimento"><span><Headset size={20} /></span>Ajuda</Link>
    </nav>

    {late.length > 0 && <Link href={`/cliente/compras/${late[0].purchase.sale_id}`} className="capp-alert"><AlertTriangle size={20} /><span><strong>{late.length} parcela{late.length === 1 ? "" : "s"} em atraso</strong><small>Pague para evitar novos encargos ou peça um acordo.</small></span><ChevronRight size={18} /></Link>}
    {pendingContracts.map((purchase) => <Link key={purchase.sale_id} href={`/cliente/compras/${purchase.sale_id}#contrato`} className="capp-alert is-info"><FileSignature size={20} /><span><strong>Contrato aguardando seu aceite</strong><small>{purchase.product}</small></span><ChevronRight size={18} /></Link>)}

    {announcements[0] && <Link href="/cliente/avisos" className={`capp-notice capp-notice-link is-${announcements[0].tone}`}><Megaphone size={18} /><div><strong>{announcements[0].title}</strong><small>Toque para ler{announcements.length > 1 ? ` · mais ${announcements.length - 1} aviso(s)` : ""}</small></div></Link>}
    {answered === "accepted" && <p className="capp-toast is-good" role="status">Acordo aceito! A CredMaisPay vai confirmar e os novos boletos aparecem aqui.</p>}
    {answered === "rejected" && <p className="capp-toast is-good" role="status">Proposta recusada. Se quiser outra condição, fale com o Atendimento.</p>}
    {answered === "expired" && <p className="capp-toast is-bad" role="alert">Esta proposta não está mais disponível.</p>}
    {preapproval && <Link href="/cliente/lojas" className="capp-notice capp-notice-link is-promo"><BadgeCheck size={18} /><div><strong>Você tem até {money(Number(preapproval.amount_cents))} pré-aprovado para comprar nas lojas parceiras</strong><small>Válido até {preapproval.valid_until.slice(8, 10)}/{preapproval.valid_until.slice(5, 7)} · toque para ver as lojas. A compra ainda passa pela análise.</small></div></Link>}
    <Proposals token={token} />
    {referralBenefit && <Link href="/cliente/indique" className="capp-alert is-info"><Gift size={20} /><span><strong>Indique e ganhe</strong><small>{referralBenefit}</small></span><ChevronRight size={18} /></Link>}
    <InstallApp />

    {items.length > 1 && <section className="capp-card capp-payoff">
      <div className="capp-card-head"><h2>Quitar tudo hoje</h2></div>
      <p className="capp-big">{money(openTotal)}</p>
      <p className="capp-muted">Soma de todas as parcelas em aberto, com o valor atualizado das atrasadas. Quitando antes, as parcelas que ainda vão vencer saem sem o acréscimo.</p>
      <Link className="capp-button is-secondary" href={payoffSales.length === 1 ? `/cliente/compras/${payoffSales[0]}#quitacao` : "/cliente/compras"}>Ver o valor com desconto</Link>
    </section>}
    <section className="capp-section" id="pagar">
      <div className="capp-section-head"><h2>Para pagar</h2>{items.length > 0 && <span className="capp-muted">pague qualquer uma, quando quiser</span>}</div>
      {items.length === 0 && <div className="capp-empty"><span>🎉</span><strong>Tudo em dia!</strong><small>Você não tem parcelas em aberto.</small></div>}
      {items.map((item, index) => <PayCard key={item.key} highlight={index === 0} title={item.label} subtitle={item.purchase.product}
        due_on={item.due_on} amount_cents={item.amount_cents} state={item.late ? "late" : "open"} lateDays={item.late ? daysLate(item.due_on, overview.today) : undefined}
        boleto_url={item.boleto_url} digitable_line={item.digitable_line} pix={item.pix} today={overview.today} pixFor={item.number ? { saleId: item.purchase.sale_id, number: item.number } : undefined} saleId={item.purchase.sale_id} />)}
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
            <span className="capp-progress"><span style={{ width: `${Math.round(paid / Math.max(1, purchase.installment_count) * 100)}%` }} /></span></span>
          <span className={`capp-pill ${purchase.status === "cancelled" ? "" : lateCount ? "is-bad" : done ? "is-good" : "is-info"}`}>{purchase.status === "cancelled" ? "Cancelada" : lateCount ? "Atraso" : done ? "Quitada" : "Em dia"}</span>
        </Link>;
      })}
    </section>
  </>;
}
