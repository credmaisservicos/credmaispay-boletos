import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, Download, FileSignature, Headset } from "lucide-react";
import { CopyButton } from "@/components/copy-button";
import { loadCustomerOverview } from "@/lib/customer/session";
import { AppContractAccept } from "../../contract-accept";
import { dayLong, daysLate, localDay, money } from "../../format";

/** One purchase: installments (boleto, digitable line, updated amount), agreement and contract. */
export default async function CustomerPurchasePage({ params }: { params: Promise<{ saleId: string }> }) {
  const { saleId } = await params;
  const overview = (await loadCustomerOverview())!;
  const purchase = overview.purchases.find((item) => item.sale_id === saleId);
  if (!purchase) notFound();
  const paid = purchase.installments.filter((item) => item.status === "paid");

  return <>
    <Link href="/cliente/compras" className="capp-back"><ArrowLeft size={16} /> Compras</Link>
    <h1 className="capp-title">{purchase.product}</h1>
    <p className="capp-muted">{purchase.store} · protocolo {purchase.protocol} · {dayLong(localDay(purchase.created_at))}</p>
    {purchase.status === "cancelled" && <p className="form-error" role="alert">Esta compra foi cancelada. Não pague os boletos dela.</p>}

    <section className="capp-grid">
      <div><span>Preço</span><strong>{money(purchase.sale_amount_cents)}</strong></div>
      <div><span>Entrada</span><strong>{money(purchase.entry_cents)}</strong></div>
      <div><span>Parcelas</span><strong>{purchase.installment_count}x</strong></div>
      <div><span>Pagas</span><strong>{paid.length}</strong></div>
    </section>

    {purchase.entry_cents > 0 && purchase.entry_status !== "paid" && purchase.entry_status !== "not_required" && <section className="capp-card">
      <div className="capp-card-head"><h2>Entrada · {money(purchase.entry_cents)}</h2></div>
      {purchase.entry_pix ? <><p className="capp-muted">Pague por Pix copia e cola:</p><div className="capp-copy"><code>{purchase.entry_pix}</code><CopyButton value={purchase.entry_pix} label="Copiar Pix" /></div></> : <p className="capp-muted">Pendente. Peça o Pix da entrada na loja ou no Atendimento.</p>}
    </section>}

    <section className="capp-section">
      <div className="capp-section-head"><h2>Parcelas</h2></div>
      {purchase.installments.map((item) => {
        const late = item.status !== "paid" && item.status !== "cancelled" && !item.renegotiated && item.due_on < overview.today;
        return <article key={item.number} className={`capp-installment ${late ? "is-late" : item.status === "paid" ? "is-paid" : ""}`}>
          <div className="capp-installment-head">
            <strong>Parcela {item.number}/{purchase.installment_count}</strong>
            <span className={`capp-pill ${item.status === "paid" ? "is-good" : late ? "is-bad" : item.renegotiated || item.status === "cancelled" ? "" : "is-info"}`}>{item.status === "paid" ? "Paga" : item.renegotiated ? "No acordo" : item.status === "cancelled" ? "Cancelada" : late ? `Atrasada ${daysLate(item.due_on, overview.today)}d` : "A vencer"}</span>
          </div>
          <p className="capp-split"><span>Vence {dayLong(item.due_on)}</span><strong>{money(item.amount_cents)}</strong></p>
          {item.status === "paid" && <p className="capp-muted"><CheckCircle2 size={14} className="inline" /> Paga{item.paid_at ? ` em ${dayLong(localDay(item.paid_at))}` : ""}{item.paid_amount_cents ? ` · ${money(item.paid_amount_cents)}` : ""}</p>}
          {late && item.updated_cents && <p className="capp-late">Valor atualizado hoje: <strong>{money(item.updated_cents)}</strong></p>}
          {item.digitable_line && <div className="capp-copy"><code>{item.digitable_line}</code><CopyButton value={item.digitable_line} label="Copiar" /></div>}
          {item.boleto_url ? <a className="capp-button is-secondary" href={item.boleto_url} target="_blank" rel="noreferrer">Abrir boleto</a>
            : item.status !== "paid" && item.status !== "cancelled" && !item.renegotiated ? <p className="capp-muted">Boleto em emissão pela CredMaisPay. Assim que sair, aparece aqui e chega por WhatsApp e e-mail — você pode pagar a qualquer momento, mesmo antes do vencimento.</p> : null}
        </article>;
      })}
    </section>

    {purchase.agreement && <section className="capp-section">
      <div className="capp-section-head"><h2>Acordo · {money(purchase.agreement.total_cents)}</h2></div>
      {purchase.agreement.installments.map((item) => <article key={item.number} className={`capp-installment ${item.status === "paid" ? "is-paid" : item.status === "open" && item.due_on < overview.today ? "is-late" : ""}`}>
        <div className="capp-installment-head"><strong>{item.is_entry ? "Entrada do acordo" : `Acordo ${item.number}`}</strong><span className={`capp-pill ${item.status === "paid" ? "is-good" : "is-info"}`}>{item.status === "paid" ? "Paga" : item.status === "open" ? "Em aberto" : "Cancelada"}</span></div>
        <p className="capp-split"><span>Vence {dayLong(item.due_on)}</span><strong>{money(item.amount_cents)}</strong></p>
        {item.digitable_line && <div className="capp-copy"><code>{item.digitable_line}</code><CopyButton value={item.digitable_line} label="Copiar" /></div>}
        {item.boleto_url && <a className="capp-button is-secondary" href={item.boleto_url} target="_blank" rel="noreferrer">Abrir boleto</a>}
      </article>)}
    </section>}

    {purchase.contract && <section className="capp-card" id="contrato">
      <div className="capp-card-head"><FileSignature size={18} /><h2>Contrato</h2></div>
      {purchase.contract.status === "accepted" ? <p className="capp-muted"><CheckCircle2 size={14} className="inline" /> Aceito em {dayLong(localDay(purchase.contract.accepted_at!))}.</p> : <p className="capp-muted">Leia e confirme o aceite. Ele formaliza a compra no crediário.</p>}
      <details open={purchase.contract.status !== "accepted"}><summary>Ler o contrato</summary><pre className="capp-contract">{purchase.contract.body}</pre></details>
      {purchase.contract.status === "pending" && <AppContractAccept saleId={purchase.sale_id} sha256={purchase.contract.sha256} />}
      <a className="capp-button is-secondary" href={`/api/cliente/contrato/${purchase.sale_id}`}><Download size={16} /> Baixar PDF</a>
    </section>}

    <Link href={`/cliente/atendimento?compra=${purchase.sale_id}`} className="capp-alert is-info"><Headset size={18} /><span><strong>Precisa de ajuda com esta compra?</strong><small>Renegociar, segunda via ou dúvidas.</small></span></Link>
  </>;
}
