import Link from "next/link";
import { FileSignature, Phone, Send } from "lucide-react";
import { remindContract } from "@/app/actions/wave3";
import { AdminAlert, AdminBadge, AdminEmpty, AdminHeading, AdminMetric, AdminMetrics, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { cpfHref } from "@/lib/security/document-ref.mjs";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { telHref, waitLane, waitText } from "@/lib/operator/sales-customers-view";
import { loadSaleContexts } from "@/lib/queries/billing";
import { selectByIds } from "@/lib/queries/batch";
import { formatDateTime } from "@/lib/ui/labels";
import "./operator-contracts.css";

const clock = () => Date.now();
const DELIVERY_STATUS: Record<string, string> = { pending: "Nova tentativa liberada", reserved: "Aguardando envio", sending: "Enviando", sent: "Aceito pelo provedor; recebimento não confirmado", failed: "Falha confirmada", unknown: "Resultado desconhecido", cancelled: "Encerrado sem reenvio" };
const LANES = [{ key: "recente", title: "Até 2 dias" }, { key: "semana", title: "Até 7 dias" }, { key: "antigo", title: "Mais de 7 dias" }] as const;

export default async function PendingContractsPage({ searchParams }: { searchParams: Promise<{ enviado?: string; erro?: string }> }) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const { data, error } = await client.from("sale_contracts").select("sale_id, store_id, created_at").eq("status", "pending").order("created_at").limit(300);
  const rows = data ?? [];
  const [sales, { data: stores }] = await Promise.all([
    loadSaleContexts(client, rows.map((row) => row.sale_id)),
    selectByIds<{ id: string; name: string }>(client, "stores", "id, name", rows.map((row) => row.store_id)),
  ]);
  const [{ data: customers }, { data: deliveries, error: deliveryError }] = await Promise.all([
    selectByIds<{ id: string; cpf: string; phone: string }>(client, "customers", "id, cpf, phone", [...sales.values()].map((sale) => sale.customerId).filter((id): id is string => Boolean(id))),
    selectByIds<{ reference_id: string; status: string; updated_at: string; channel_outcomes: Record<string, string> | null }>(client, "operational_deliveries", "reference_id, status, updated_at, channel_outcomes", rows.map((row) => row.sale_id), "reference_id", { kind: "contract" }),
  ]);
  const latestDelivery = new Map([...deliveries].sort((a, b) => a.updated_at.localeCompare(b.updated_at)).map((delivery) => [delivery.reference_id, delivery]));
  const customerById = new Map(customers.map((row) => [row.id, row]));
  const storeName = new Map(stores.map((row) => [row.id, row.name]));
  const now = clock();
  const late = rows.filter((row) => waitLane(row.created_at, now) !== "recente").length;
  const lanes = [...LANES].reverse().map((lane) => ({ ...lane, items: rows.slice(1).filter((row) => waitLane(row.created_at, now) === lane.key) }));

  const contractCard = (row: (typeof rows)[number], urgent = false) => {
    const sale = sales.get(row.sale_id);
    const customer = sale?.customerId ? customerById.get(sale.customerId) : undefined;
    const delivery = latestDelivery.get(row.sale_id);
    const channels = [delivery?.channel_outcomes?.email && "E-mail", delivery?.channel_outcomes?.whatsapp && "WhatsApp"].filter(Boolean).join(" e ");
    return <article key={row.sale_id} className={`a2-contract-card${urgent ? " is-urgent" : ""}`}>
      <header><span><FileSignature size={15} aria-hidden="true" />{waitText(row.created_at, now)}</span>{delivery && <AdminBadge tone={delivery.status === "failed" ? "danger" : delivery.status === "sent" ? "success" : "warning"}>{DELIVERY_STATUS[delivery.status] ?? "Em conferência"}</AdminBadge>}</header>
      <h3>{sale ? <Link href={`/operador/solicitacoes/${sale.applicationId}`}>{sale.customerName}</Link> : "Cliente"}</h3>
      <p>{storeName.get(row.store_id) ?? "Loja"} · {sale?.protocol ?? "Protocolo indisponível"} · contrato criado {formatDateTime(row.created_at)}</p>
      <p>{delivery ? <>Último lembrete: {DELIVERY_STATUS[delivery.status] ?? "Em conferência"}{channels && ` · ${channels}`} · {formatDateTime(delivery.updated_at)}</> : deliveryError ? "Histórico de lembretes indisponível." : "Nenhum lembrete registrado."}</p>
      <footer><form action={remindContract}><input type="hidden" name="sale_id" value={row.sale_id} /><AdminSubmit className="is-primary" pendingLabel="Enviando…"><Send size={14} aria-hidden="true" /> Enviar lembrete</AdminSubmit></form>
        {customer && <nav aria-label={`Ações para ${sale?.customerName ?? "cliente"}`}>{telHref(customer.phone) && <a className="a2-button" href={telHref(customer.phone)!}><Phone size={14} aria-hidden="true" /> Ligar</a>}<Link className="a2-button" href={operatorCan(membership.operator_role, "credit") ? cpfHref(customer.cpf) : `/operador/cpf/r/${customer.id}`}>Ficha do cliente</Link></nav>}
      </footer>
    </article>;
  };

  const errorMessage = params.erro === "canal" ? "Nenhum canal aceitou o envio. Confira a disponibilidade e os contatos autorizados; a falha foi registrada." : params.erro === "incerto" ? "O envio pode ter ocorrido. Confira Entregas antes de liberar outra tentativa." : params.erro === "pendente" ? "Já existe uma entrega pendente, incerta ou recente, o contrato mudou ou o limite de três lembretes foi atingido. Confira Entregas." : "Não foi possível solicitar o envio.";
  const total = rows.length;
  return <AdminScreen>
    <AdminHeading title="Contratos aguardando aceite" description="O aceite confirma o contrato. A entrada, quando exigida, é paga em etapa separada." actions={<Link className="a2-button" href="/operador/entregas">Conferir entregas</Link>} />
    {params.enviado && <AdminAlert tone="success">Pedido de envio aceito por pelo menos um provedor. Isso não confirma recebimento ou leitura pelo cliente.</AdminAlert>}
    {params.erro && <AdminAlert tone="danger">{errorMessage}</AdminAlert>}
    {error && <AdminAlert tone="danger">Não foi possível carregar os contratos. Atualize a página.</AdminAlert>}
    <AdminMetrics><AdminMetric label="Aguardando aceite" value={total} hint={total === 300 ? "Exibindo os 300 contratos mais antigos" : undefined} /><AdminMetric label="Há mais de 2 dias" value={late} hint="Priorize estes lembretes" /></AdminMetrics>
    {error ? null : total === 0 ? <AdminPanel><AdminEmpty title="Nenhum contrato aguardando aceite" description="Quando uma venda for concluída, o contrato aparecerá aqui até o cliente aceitar." action={<Link className="a2-button" href="/operador/vendas">Ver vendas</Link>} /></AdminPanel> : <AdminPanel title="Fila de contratos" description="A espera mais longa aparece primeiro.">
      {rows[0] && contractCard(rows[0], true)}
      {total > 1 && <div className="a2-contract-lanes">{lanes.filter((lane) => lane.items.length > 0).map((lane) => <section key={lane.key}><h3>{lane.title}<span>{lane.items.length}</span></h3>{lane.items.map((row) => contractCard(row))}</section>)}</div>}
    </AdminPanel>}
    <details className="a2-contract-rules"><summary>Como funcionam os lembretes</summary><ul><li>O sistema aguarda dois dias entre envios automáticos; o envio manual pode antecipar o próximo após uma hora.</li><li>Até três lembretes aceitos pelo provedor por contrato. Uma falha confirmada não consome tentativa.</li><li>Confira Entregas para acompanhar o provedor. O aceite aparece na ficha da compra.</li></ul></details>
  </AdminScreen>;
}
