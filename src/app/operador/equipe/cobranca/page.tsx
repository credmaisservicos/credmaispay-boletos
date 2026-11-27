import Link from "next/link";
import { z } from "zod";
import { ErrorNote, FilterChips } from "@/components/ui";
import { requireOperatorPermission } from "@/lib/operator/context";
import { isPreviewMode } from "@/lib/preview/client";
import { formatCents, formatDay, todayInBrazil } from "@/lib/ui/labels";

const periods = ["7", "30", "90"] as const;
const deadlineSchema = z.object({ credit: z.number(), support: z.number(), collection: z.number() });
const rowSchema = z.array(z.object({
  user_id: z.uuid(), display_name: z.string(), active: z.boolean(), contacts: z.number(), promises: z.number(),
  recovered_installments: z.number(), recovered_cents: z.number(),
}));
const queues = [
  { key: "credit", label: "Análise de crédito", href: "/operador/fila?filtro=aguardando" },
  { key: "support", label: "Suporte às lojas", href: "/operador/suporte?filtro=responder" },
  { key: "collection", label: "Retornos de cobrança", href: "/operador/cobranca-hoje" },
] as const;

export default async function OperatorCollectionProductivity({ searchParams }: { searchParams: Promise<{ periodo?: string }> }) {
  const { client } = await requireOperatorPermission("admin");
  const [params, preview] = await Promise.all([searchParams, isPreviewMode()]);
  const parsedPeriod = z.enum(periods).safeParse(params.periodo);
  const period = parsedPeriod.success ? parsedPeriod.data : "30";
  const to = todayInBrazil();
  const start = new Date(`${to}T12:00:00Z`);
  start.setUTCDate(start.getUTCDate() - Number(period) + 1);
  const from = start.toISOString().slice(0, 10);
  const [productivity, deadlines] = preview ? [null, null] : await Promise.all([
    client.rpc("operator_collection_productivity", { p_from: from, p_to: to }),
    client.rpc("operator_queue_deadline_alerts"),
  ]);
  const rows = rowSchema.safeParse(productivity?.data);
  const alerts = deadlineSchema.safeParse(deadlines?.data);
  return <div className="page-content ob-page">
    <header className="ob-hello"><div><p>Equipe</p><h1>Produtividade e prazos</h1></div><Link className="ob-btn" href="/operador/equipe">Voltar à equipe</Link></header>
    {preview ? <p className="ob-quiet">Entre na conta da operação para consultar os indicadores.</p> : <>
      <section className="ob-card" aria-labelledby="operator-queue-deadlines">
        <div className="ob-head"><h2 id="operator-queue-deadlines">Prazos vencidos nas filas</h2></div>
        {!alerts.success ? <ErrorNote retry>Não foi possível consultar os prazos.</ErrorNote> : <ul className="ob-list">
          {queues.map(queue => <li key={queue.key}>
            <Link className="table-link" href={queue.href}>{queue.label}</Link>
            {alerts.data[queue.key] > 0 ? <strong className="status-pill status-rejected">{alerts.data[queue.key]} com prazo vencido</strong> : <small className="ob-quiet">Em dia</small>}
          </li>)}
        </ul>}
      </section>
      <section className="ob-card" aria-labelledby="operator-collection-productivity">
        <div className="ob-head"><div><h2 id="operator-collection-productivity">Cobrança por pessoa</h2><p>{formatDay(from)} a {formatDay(to)} · Horário de Brasília</p></div></div>
        <FilterChips active={period} items={periods.map(key => ({ key, label: `${key} dias`, href: `/operador/equipe/cobranca?periodo=${key}` }))} />
        <p className="ob-quiet">O valor recebido considera a última promessa registrada até 7 dias antes do pagamento da mesma parcela vencida. Cada parcela entra uma vez e precisa ter autor e valor recebido registrados.</p>
        {!rows.success ? <ErrorNote retry>Não foi possível consultar a produtividade.</ErrorNote> : rows.data.length === 0
          ? <p className="ob-ghost">Nenhum registro atribuído à equipe neste período.</p>
          : <div className="overflow-x-auto"><table className="data-table money-table">
            <thead><tr><th scope="col">Pessoa</th><th scope="col">Contatos registrados</th><th scope="col">Promessas registradas</th><th scope="col">Parcelas pagas após promessa vinculada</th><th scope="col">Valor recebido</th></tr></thead>
            <tbody>{rows.data.map(row => <tr key={row.user_id}>
              <th scope="row">{row.display_name}{!row.active && <small> · Acesso desativado</small>}</th><td>{row.contacts}</td><td>{row.promises}</td><td>{row.recovered_installments}</td><td>{formatCents(row.recovered_cents)}</td>
            </tr>)}</tbody>
          </table></div>}
      </section>
    </>}
  </div>;
}
