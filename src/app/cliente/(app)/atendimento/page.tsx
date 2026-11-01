import { MessageCircle, Phone } from "lucide-react";
import { loadCustomerOverview } from "@/lib/customer/session";
import { createCustomerRequest } from "./actions";
import { dayLong, KIND_LABELS, localDay } from "../format";

const ERRORS: Record<string, string> = { invalid: "Escreva a sua mensagem (mínimo 3 letras).", too_many: "Muitos pedidos hoje. Aguarde a resposta.", invalid_session: "Sua sessão terminou. Entre novamente." };

/** Service requests to CredMaisPay (renegotiation, second copy, data update, questions). */
export default async function CustomerSupportPage({ searchParams }: { searchParams: Promise<{ compra?: string; assunto?: string; enviado?: string; erro?: string }> }) {
  const overview = (await loadCustomerOverview())!;
  const params = await searchParams;
  const selected = overview.purchases.find((item) => item.sale_id === params.compra)?.sale_id ?? "";
  return <>
    <h1 className="capp-title">Atendimento</h1>
    {params.enviado && <p className="capp-toast is-good" role="status">Pedido enviado. A CredMaisPay responde por aqui e pelo WhatsApp ou e-mail.</p>}
    {params.erro && <p className="capp-toast is-bad" role="alert">{ERRORS[params.erro] ?? "Não foi possível enviar."}</p>}
    <section className="capp-card">
      <div className="capp-card-head"><MessageCircle size={18} /><h2>Novo pedido</h2></div>
      <form action={createCustomerRequest} className="capp-form">
        <label htmlFor="req-kind">Assunto</label>
        <select id="req-kind" name="kind" defaultValue={params.assunto && params.assunto in KIND_LABELS ? params.assunto : selected ? "renegociacao" : "duvida"}>{Object.entries(KIND_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
        <label htmlFor="req-sale">Compra (opcional)</label>
        <select id="req-sale" name="sale_id" defaultValue={selected}><option value="">Nenhuma em especial</option>{overview.purchases.map((purchase) => <option key={purchase.sale_id} value={purchase.sale_id}>{purchase.product} · {purchase.store}</option>)}</select>
        <label htmlFor="req-message">Mensagem</label>
        <textarea id="req-message" name="message" rows={4} required minLength={3} maxLength={2000} placeholder="Ex.: quero renegociar a parcela de dezembro em 2 vezes." />
        <button className="capp-button" type="submit">Enviar pedido</button>
      </form>
    </section>
    {overview.support && (overview.support.phone || overview.support.email) && <p className="capp-muted"><Phone size={14} className="inline" /> Também pelo {[overview.support.phone, overview.support.email].filter(Boolean).join(" · ")}.</p>}
    <section className="capp-section">
      <div className="capp-section-head"><h2>Meus pedidos</h2></div>
      {overview.requests.length === 0 && <div className="capp-empty"><span>💬</span><strong>Nenhum pedido ainda</strong><small>Quando você pedir algo, a resposta aparece aqui.</small></div>}
      {overview.requests.map((request) => <article key={request.id} className="capp-card">
        <div className="capp-installment-head"><strong>{KIND_LABELS[request.kind] ?? request.kind}</strong><span className={`capp-pill ${request.status === "open" ? "is-info" : "is-good"}`}>{request.status === "open" ? "Aguardando" : request.status === "answered" ? "Respondido" : "Encerrado"}</span></div>
        <p className="capp-muted">{dayLong(localDay(request.created_at))}{request.protocol ? ` · compra ${request.protocol}` : ""}</p>
        <p>{request.message}</p>
        {request.response && <p className="capp-answer"><strong>CredMaisPay:</strong> {request.response}</p>}
      </article>)}
    </section>
  </>;
}
