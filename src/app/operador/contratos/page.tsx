import { cpfHref } from "@/lib/security/document-ref.mjs";
import Link from "next/link";
import { ActionMenu } from "@/components/action-menu";
import { CheckCircle2, FileSignature, Phone, Send } from "lucide-react";
import { remindContract } from "@/app/actions/wave3";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { telHref, waitLane, waitText } from "@/lib/operator/sales-customers-view";
import { loadSaleContexts } from "@/lib/queries/billing";
import { selectByIds } from "@/lib/queries/batch";
import { formatDateTime } from "@/lib/ui/labels";
import "./contratos.css";

const clock = () => Date.now();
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
  const { data: customers } = await selectByIds<{ id: string; cpf: string; phone: string }>(client, "customers", "id, cpf, phone", [...sales.values()].map((sale) => sale.customerId).filter((id): id is string => Boolean(id)));
  const customerById = new Map(customers.map((row) => [row.id, row]));
  const storeName = new Map(stores.map((row) => [row.id, row.name]));
  const now = clock();
  const late = rows.filter((row) => waitLane(row.created_at, now) !== "recente").length;
  const urgent = rows[0];
  const lanes = [...LANES].reverse().map((lane) => ({ ...lane, items: rows.slice(1).filter((row) => waitLane(row.created_at, now) === lane.key) }));

  // One contract: who, where, how long it waits, and the actions.
  const card = (row: (typeof rows)[number]) => {
    const sale = sales.get(row.sale_id);
    const customer = sale?.customerId ? customerById.get(sale.customerId) : undefined;
    return <>
      <div className="ct-top"><span className="ob-ico" aria-hidden="true"><FileSignature size={15} /></span><time dateTime={row.created_at}>{waitText(row.created_at, now)}</time></div>
      {sale ? <Link className="row-title" href={`/operador/solicitacoes/${sale.applicationId}`}>{sale.customerName}</Link> : <strong>Cliente</strong>}
      <small>{storeName.get(row.store_id) ?? "Loja"} · {sale?.protocol} · gerado em {formatDateTime(row.created_at)}</small>
      <div className="ct-acts">
        <form action={remindContract}><input type="hidden" name="sale_id" value={row.sale_id} /><button className="ob-btn is-dark" type="submit"><Send size={14} aria-hidden="true" /> Enviar lembrete</button></form>
        {customer && <ActionMenu label="Mais opções" title={sale?.customerName ?? "Contrato"}>
          {telHref(customer.phone) && <a className="button-secondary" href={telHref(customer.phone)!}><Phone size={14} aria-hidden="true" /> Ligar</a>}
          <Link className="button-secondary" href={cpfHref(customer.cpf)}>Ficha do cliente</Link>
        </ActionMenu>}
      </div>
    </>;
  };

  return <div className="page-content ob-page ct-page">
    <header className="ob-hello">
      <h1>Contratos aguardando aceite</h1>
      <div className="ob-acts"><Link href="/operador/entregas" className="ob-btn">Conferir entregas</Link></div>
    </header>
    {params.enviado && <div className="info-banner" role="status">Pedido de envio aceito por pelo menos um provedor. Isso não comprova recebimento nem leitura pelo cliente.</div>}
    {params.erro && <ErrorNote>{params.erro === "canal" ? "Nenhum canal aceitou o envio: confira a disponibilidade e o contato autorizado. A falha ficou registrada para recuperação." : params.erro === "incerto" ? "O envio pode ter ocorrido. Confira o provedor em Entregas antes de liberar outra tentativa." : params.erro === "pendente" ? "Já existe uma entrega pendente, incerta ou recente, o contrato mudou ou o limite de 3 lembretes foi atingido. Confira as entregas antes de tentar de novo." : "Não foi possível solicitar o envio."}</ErrorNote>}
    {error && <ErrorNote retry>Não foi possível carregar os contratos.</ErrorNote>}

    {!error && rows.length === 0 ? <section className="ob-card ct-empty"><CheckCircle2 size={26} aria-hidden="true" /><strong>Nenhum contrato aguardando aceite.</strong><span>Quando uma venda for fechada, o contrato espera o aceite do cliente aqui. Passou de 2 dias, vale lembrar o cliente.</span><Link className="ob-btn is-dark" href="/operador/vendas">Ver vendas</Link></section> : !error && <section className="ob-card" aria-labelledby="ct-queue">
      <div className="ob-head"><div><h2 id="ct-queue">Fila de contratos</h2><p>{rows.length}{rows.length === 300 ? " contratos mais antigos" : rows.length === 1 ? " contrato pendente" : " contratos pendentes"}{late > 0 && " · " + late + " há mais de 2 dias"}</p></div></div>
      {urgent && <article className="ct-urgent" aria-label="Contrato esperando há mais tempo"><span className="ob-chip is-on">Espera há mais tempo</span>{card(urgent)}</article>}
      {rows.length > 1 && <div className="ob-cols ct-lanes">{lanes.filter((lane) => lane.items.length > 0).map((lane) => <section key={lane.key} className="ob-col" aria-label={lane.title}>
        <header><span>{lane.title}</span><span>{lane.items.length}</span></header>
        <ul className="ct-items">{lane.items.map((row) => <li key={row.sale_id} className="ct-item">{card(row)}</li>)}</ul>
      </section>)}</div>}
    </section>}
    <details className="ob-card ob-fold">
      <summary>Como funcionam os lembretes</summary>
      <ul className="rail-rules">
        <li>O sistema aguarda dois dias entre envios automáticos. Um envio manual pode antecipar o próximo lembrete após uma hora.</li>
        <li>O limite é de três lembretes aceitos pelo provedor por contrato, somando envios manuais e automáticos. Uma falha confirmada mantém o saldo de envios.</li>
        <li>Em Entregas, acompanhe a confirmação do provedor. O aceite do contrato aparece na ficha da compra.</li>
      </ul>
    </details>
  </div>;
}
