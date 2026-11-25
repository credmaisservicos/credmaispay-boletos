import { cpfHref } from "@/lib/security/document-ref.mjs";
import Link from "next/link";
import { CheckCircle2, FileSignature, Phone, Send } from "lucide-react";
import { remindContract } from "@/app/actions/wave3";
import { CountUp } from "@/components/operator/count-up";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { telHref, waitLane, waitText } from "@/lib/operator/sales-customers-view";
import { loadSaleContexts } from "@/lib/queries/billing";
import { selectByIds } from "@/lib/queries/batch";
import { formatDateTime } from "@/lib/ui/labels";
import "./contratos.css";

const clock = () => Date.now();
const DELIVERY_STATUS: Record<string, string> = { pending: "Nova tentativa liberada", reserved: "Pendente de envio", sending: "Enviando", sent: "Aceito pelo provedor ou conferido", failed: "Falha confirmada", unknown: "Resultado desconhecido", cancelled: "Encerrado sem reenvio" };
const LANES = [{ key: "recente", title: "Até 2 dias", hint: "Dentro do prazo" }, { key: "semana", title: "Até 7 dias", hint: "Vale um lembrete" }, { key: "antigo", title: "Mais de 7 dias", hint: "Ligue para o cliente" }] as const;

/** Sales whose contract is still waiting for the customer's acceptance, as a work queue: oldest first, grouped by waiting time. */
export default async function PendingContractsPage({ searchParams }: { searchParams: Promise<{ enviado?: string; erro?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const { data, error } = await client.from("sale_contracts").select("sale_id, store_id, created_at").eq("status", "pending").order("created_at").limit(300);
  const rows = data ?? [];
  const [sales, { data: stores }] = await Promise.all([
    loadSaleContexts(client, rows.map((row) => row.sale_id)),
    selectByIds<{ id: string; name: string }>(client, "stores", "id, name", rows.map((row) => row.store_id)),
  ]);
  const [{ data: customers }, { data: deliveries, error: deliveryError }] = await Promise.all([
    selectByIds<{ id: string; cpf: string; phone: string }>(client, "customers", "id, cpf, phone", [...sales.values()].map((sale) => sale.customerId).filter((id): id is string => Boolean(id))),
    selectByIds<{ reference_id: string; status: string; updated_at: string; channel_outcomes: Record<string, string> | null }>(client, "operational_deliveries", "reference_id, status, updated_at, channel_outcomes", rows.map(row => row.sale_id), "reference_id", { kind: "contract" }),
  ]);
  const latestDelivery = new Map([...deliveries].sort((a, b) => a.updated_at.localeCompare(b.updated_at)).map(delivery => [delivery.reference_id, delivery]));
  const customerById = new Map(customers.map((row) => [row.id, row]));
  const storeName = new Map(stores.map((row) => [row.id, row.name]));
  const now = clock();
  const late = rows.filter((row) => waitLane(row.created_at, now) !== "recente").length;
  const onTimeShare = rows.length ? Math.round((rows.length - late) / rows.length * 100) : 100;
  const urgent = rows[0];
  const lanes = LANES.map((lane) => ({ ...lane, items: rows.slice(1).filter((row) => waitLane(row.created_at, now) === lane.key) }));

  // One contract: who, where, how long it waits, and the actions.
  const card = (row: (typeof rows)[number]) => {
    const sale = sales.get(row.sale_id);
    const customer = sale?.customerId ? customerById.get(sale.customerId) : undefined;
    const delivery = latestDelivery.get(row.sale_id);
    const channels = [delivery?.channel_outcomes?.email && "E-mail", delivery?.channel_outcomes?.whatsapp && "WhatsApp"].filter(Boolean).join(" e ");
    const hours = Math.max(0, Math.floor((now - Date.parse(row.created_at)) / 3_600_000));
    return <>
      <div className="ct-top"><span className="ob-ico" aria-hidden="true"><FileSignature size={15} /></span><time dateTime={row.created_at}>{waitText(row.created_at, now)}</time></div>
      {sale ? <Link className="row-title" href={`/operador/solicitacoes/${sale.applicationId}`}>{sale.customerName}</Link> : <strong>Cliente</strong>}
      <small>{storeName.get(row.store_id) ?? "Loja"} · {sale?.protocol} · gerado em {formatDateTime(row.created_at)}</small>
      <small>{delivery ? <>Último lembrete: {DELIVERY_STATUS[delivery.status] ?? "Em conferência"}{channels && ` · ${channels}`} · {formatDateTime(delivery.updated_at)}</> : deliveryError ? "Histórico de lembretes indisponível." : "Nenhum lembrete registrado."}</small>
      <span className="offer-validity" role="img" aria-label="Tempo esperando, até 7 dias"><i style={{ width: `${Math.min(100, hours / 168 * 100)}%`, background: hours > 48 ? "var(--bad)" : "var(--ink)" }} /></span>
      <div className="ct-acts">
        <form action={remindContract}><input type="hidden" name="sale_id" value={row.sale_id} /><button className="ob-btn is-dark" type="submit"><Send size={14} aria-hidden="true" /> Enviar lembrete</button></form>
        {telHref(customer?.phone) && <a className="ob-btn" href={telHref(customer?.phone)!}><Phone size={14} aria-hidden="true" /> Ligar</a>}
        {customer && <Link className="ob-btn" href={cpfHref(customer.cpf)}>Ficha</Link>}
      </div>
    </>;
  };

  return <div className="page-content ob-page ct-page">
    <header className="ob-hello">
      <div><p>Clientes que ainda não aceitaram o contrato da compra. Os mais antigos vêm primeiro.</p><h1>Contratos aguardando aceite</h1></div>
      <div className="ob-acts"><Link href="/operador/entregas" className="ob-btn">Conferir entregas</Link></div>
    </header>
    {params.enviado && <div className="info-banner" role="status">Pedido de envio aceito por pelo menos um provedor. Isso não comprova recebimento nem leitura pelo cliente.</div>}
    {params.erro && <ErrorNote>{params.erro === "canal" ? "Nenhum canal aceitou o envio: confira a disponibilidade e o contato autorizado. A falha ficou registrada para recuperação." : params.erro === "incerto" ? "O envio pode ter ocorrido. Confira o provedor em Entregas antes de liberar outra tentativa." : params.erro === "pendente" ? "Já existe uma entrega pendente, incerta ou recente, o contrato mudou ou o limite de 3 lembretes foi atingido. Confira as entregas antes de tentar de novo." : "Não foi possível solicitar o envio."}</ErrorNote>}
    {error && <ErrorNote retry>Não foi possível carregar os contratos.</ErrorNote>}
    <p className="ob-quiet">O aceite confirma o contrato. A entrada, quando exigida, é paga em uma etapa separada.</p>

    <div className="ct-top-grid">
      <section className="ob-card ob-dark" aria-label="Contratos esperando aceite">
        <div className="ob-head"><div><h2>Esperando aceite</h2><p>Até 3 lembretes aceitos pelo provedor, somando manuais e automáticos.</p></div></div>
        <strong className="ob-big"><CountUp value={rows.length} /></strong>
        <small className="ob-label">{late ? `${late} há mais de 2 dias` : rows.length ? "todos dentro de 2 dias" : "nenhum pendente"}</small>
        <div className="ob-ring om-rise" style={{ ["--v" as string]: onTimeShare }} role="img" aria-label={`${onTimeShare}% dos contratos esperam há menos de 2 dias`}><span>{onTimeShare}%<small>até 2 dias</small></span></div>
      </section>
      <details className="ob-card"><summary className="disclosure-button">Como funcionam os lembretes</summary><p className="ob-quiet">O sistema aguarda 2 dias entre os lembretes automáticos.</p>
        <ul className="ob-list">
          <li><div><span className="ob-ico">1</span><span className="ob-txt"><strong>Envio manual</strong><small>Pode antecipar o próximo lembrete depois de 1 hora.</small></span></div></li>
          <li><div><span className="ob-ico">3</span><span className="ob-txt"><strong>Limite por contrato</strong><small>Falhas confirmadas não consomem o limite.</small></span></div></li>
          <li><div><span className="ob-ico">!</span><span className="ob-txt"><strong>Sem prova de leitura</strong><small>O pedido aceito não comprova que o cliente recebeu.</small></span></div></li>
        </ul>
      </details>
    </div>
    {rows.length === 300 && <p className="ob-quiet">Mostrando os 300 contratos mais antigos.</p>}

    {!error && rows.length === 0 ? <section className="ob-card ct-empty"><CheckCircle2 size={26} aria-hidden="true" /><strong>Nenhum contrato aguardando aceite.</strong><span>Quando uma venda for fechada, o contrato espera o aceite do cliente aqui. Passou de 2 dias, vale lembrar o cliente.</span><Link className="ob-btn is-dark" href="/operador/vendas">Ver vendas</Link></section> : <section className="ob-card" aria-labelledby="ct-queue">
      <div className="ob-head"><div><h2 id="ct-queue">Fila de contratos</h2><p>Do mais antigo ao mais novo, em colunas por tempo de espera.</p></div><span className="ob-chip is-on">{rows.length}</span></div>
      {urgent && <article className="ct-urgent" aria-label="Contrato esperando há mais tempo"><span className="ob-chip is-on">Espera há mais tempo</span>{card(urgent)}</article>}
      {rows.length > 1 && <div className="ob-cols ct-lanes">{lanes.map((lane) => <section key={lane.key} className="ob-col" aria-label={lane.title}>
        <header><span>{lane.title}</span><span>{lane.items.length}</span></header>
        {lane.items.length === 0 ? <p className="ob-ghost">{lane.hint}: nada aqui</p> : <ul className="ct-items">{lane.items.map((row) => <li key={row.sale_id} className="ct-item">{card(row)}</li>)}</ul>}
      </section>)}</div>}
    </section>}
  </div>;
}
