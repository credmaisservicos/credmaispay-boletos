import Link from "next/link";
import { AdminAlert, AdminBadge, AdminEmpty, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminConfirmAction } from "@/components/operator/admin-confirm-action";
import { recoverOperationalDelivery } from "@/app/actions/delivery-recovery";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { loadSaleContexts } from "@/lib/queries/billing";
import { selectByIds } from "@/lib/queries/batch";
import { formatDateTime } from "@/lib/ui/labels";
import "./operator-deliveries.css";

const FILTERS = {
  pendentes: { label: "Pendências", states: ["pending", "reserved", "sending", "failed", "unknown"] },
  incertas: { label: "Resultado desconhecido", states: ["unknown"] },
  falhas: { label: "Falhas confirmadas", states: ["failed"] },
  historico: { label: "Histórico", states: ["sent", "cancelled"] },
};
const STATES: Record<string, string> = { pending: "Nova tentativa liberada", reserved: "Reservada, sem envio iniciado", sending: "Envio iniciado", sent: "Aceita ou conferida", failed: "Falha confirmada", unknown: "Resultado desconhecido", cancelled: "Encerrada sem reenvio" };
const KINDS: Record<string, string> = { promise: "Promessa de pagamento", contract: "Lembrete de contrato", welcome: "Link de aceite", monthly: "Resumo mensal" };
const CHANNELS: Record<string, string> = { accepted: "aceito pelo provedor", failed: "falhou antes da aceitação", unknown: "resultado desconhecido", skipped: "sem destinatário" };
const ERRORS: Record<string, string> = { dados: "Confira os dados, escreva de 10 a 1.000 caracteres e confirme a operação.", alterada: "A rotina ou outro administrador atualizou esta entrega. Confira a situação antes de tentar novamente.", salvar: "Não foi possível registrar a recuperação. Atualize a página e tente novamente." };
const FAILURE: Record<string, string> = { no_recipient: "Nenhum destinatário disponível.", provider_rejected: "Canal indisponível, destinatário ausente ou pedido rejeitado antes da aceitação.", provider_unknown: "O provedor pode ter aceitado a mensagem. É necessário conferir antes de liberar outra tentativa.", interrupted: "A rotina perdeu a confirmação. Se o envio já havia começado, confira no provedor.", not_applicable: "Lembrete encerrado porque a promessa ou o contrato deixou de ser aplicável." };
type Delivery = { id: string; kind: string; reference_id: string | null; store_id: string | null; scope: string | null; report_month: string | null; cycle: number; status: string; attempts: number; error_code: string | null; created_at: string; updated_at: string; retry_after: string; channel_outcomes: Record<string, string> };

export default async function OperatorDeliveriesPage({ searchParams }: { searchParams: Promise<{ filtro?: string; pagina?: string; erro?: string; atualizada?: string }> }) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const filter = params.filtro && Object.hasOwn(FILTERS, params.filtro) ? params.filtro as keyof typeof FILTERS : "pendentes";
  const page = Math.max(1, Math.min(10_000, Number.parseInt(params.pagina ?? "1", 10) || 1));
  const { data, error } = await client.from("operational_deliveries").select("id,kind,reference_id,store_id,scope,report_month,cycle,status,attempts,error_code,created_at,updated_at,retry_after,channel_outcomes")
    .in("status", FILTERS[filter].states).order("created_at", { ascending: false }).order("id", { ascending: false }).range((page - 1) * 50, page * 50);
  const rows = (data ?? []) as Delivery[];
  const visible = rows.slice(0, 50);
  const [{ data: stores }, { data: contacts }] = await Promise.all([
    selectByIds<{ id: string; name: string }>(client, "stores", "id,name", visible.map((row) => row.store_id ?? "")),
    selectByIds<{ id: string; sale_id: string }>(client, "collection_contacts", "id,sale_id", visible.filter((row) => row.kind === "promise").map((row) => row.reference_id ?? "")),
  ]);
  const storeNames = new Map(stores.map((row) => [row.id, row.name]));
  const promiseSales = new Map(contacts.map((row) => [row.id, row.sale_id]));
  const sales = await loadSaleContexts(client, visible.map((row) => row.kind === "contract" || row.kind === "welcome" ? row.reference_id ?? "" : promiseSales.get(row.reference_id ?? "") ?? ""));
  const canRecover = operatorCan(membership.operator_role, "admin");
  const pageHref = (next: number) => `/operador/entregas?${new URLSearchParams({ filtro: filter, ...(next > 1 ? { pagina: String(next) } : {}) })}`;
  const errorText = ERRORS[params.erro ?? ""] ?? ERRORS.salvar;

  return <AdminScreen>
    <div className="screen-head"><div className="titles"><h1>Envios</h1><p className="lede">Tudo que saiu para clientes e lojas: lembretes, cobranças e aceites. Falha aqui é cliente sem aviso — reenvie ou corrija o contato.</p></div><div className="head-actions"><Link className="btn" href="/operador/saude">Saúde do sistema</Link>{canRecover && <Link className="btn" href="/operador/whatsapp">WhatsApp</Link>}</div></div>
    {params.atualizada && <AdminAlert tone="success">Conferência registrada. Tentativas liberadas seguem na próxima rotina; reenvio do link de aceite fica na venda.</AdminAlert>}
    {params.erro && <AdminAlert tone="danger">{errorText}</AdminAlert>}
    <AdminPanel title="Fila de entregas" description="Envios recentes primeiro; histórico e falhas ficam separados por filtro." className="card">
      <nav className="tabs" aria-label="Filtrar entregas">{Object.entries(FILTERS).map(([key, item]) => <Link className={`tab${filter === key ? " active" : ""}`} key={key} href={`/operador/entregas?filtro=${key}`} aria-current={filter === key ? "page" : undefined}>{item.label}<span className="t-count">{key === filter ? visible.length : ""}</span></Link>)}</nav>
      {error && <AdminAlert tone="danger">Não foi possível carregar as entregas. Atualize a página.</AdminAlert>}
      {!error && rows.length === 0 && <AdminEmpty title={filter === "pendentes" ? "Nenhuma entrega precisa de atenção" : "Nenhuma entrega neste filtro"} description={filter === "pendentes" ? "Quando uma entrega falhar ou ficar incerta, ela aparecerá aqui para conferência." : "Tente outro filtro para consultar as entregas."} />}
      <ul className="a2-delivery-list">{visible.map((row) => {
        const saleId = row.kind === "contract" || row.kind === "welcome" ? row.reference_id : row.kind === "promise" ? promiseSales.get(row.reference_id ?? "") : null;
        const sale = saleId ? sales.get(saleId) : undefined;
        const storeName = row.store_id ? storeNames.get(row.store_id) ?? "Loja indisponível" : null;
        const needsReview = row.status === "failed" || row.status === "unknown";
        const bad = row.status === "unknown" || row.status === "failed";
        return <li key={row.id}>
          <article className={`card card-pad${bad ? " is-alert" : ""}`}>
            <header><div><h3>{KINDS[row.kind] ?? row.kind}</h3><p>{row.kind === "monthly" ? `${row.scope === "operator" ? "Operação" : "Loja"} · ${row.report_month?.slice(0, 7)}` : formatDateTime(row.created_at)}{storeName ? ` · ${storeName}` : ""}</p>{sale && <Link href={`/operador/solicitacoes/${sale.applicationId}`}>{sale.customerName} · {sale.protocol}</Link>}</div><AdminBadge tone={bad ? "warning" : row.status === "sent" ? "success" : "neutral"}>{STATES[row.status] ?? row.status}</AdminBadge></header>
            <p>{row.attempts} {row.attempts === 1 ? "tentativa" : "tentativas"}{row.kind === "contract" ? ` · lembrete ${row.cycle} de 3` : ""}</p>
            {row.error_code && <AdminAlert tone={bad ? "warning" : "info"}>{FAILURE[row.error_code] ?? "Confira a operação antes de reenviar."}</AdminAlert>}
            {row.status === "failed" && <p>{row.attempts < 5 ? `Próxima tentativa automática após ${formatDateTime(row.retry_after)}.` : "Tentativas automáticas esgotadas. Um administrador pode corrigir a causa e liberar outra."}</p>}
            {canRecover && needsReview && <AdminConfirmAction action={recoverOperationalDelivery} hidden={{ id: row.id, updated_at: row.updated_at, filtro: filter, pagina: String(page) }} label={row.status === "failed" ? "Conferir e liberar tentativa" : "Conferir resultado incerto"}
              warning="A aceitação do provedor é registrada separadamente. Uma entrega incerta pode duplicar a mensagem se for reenviada sem evidência."
              confirmationName="confirmed" confirmationValue="yes" confirmLabel="Conferi a evidência e confirmo esta operação">
              <label>Resultado da conferência<select name="outcome" required defaultValue=""><option value="" disabled>Selecione o que foi comprovado</option>{row.status === "failed" ? <option value="retry">Causa corrigida; liberar nova tentativa</option> : <><option value="sent">Provedor confirmou aceitação; registrar sem reenviar</option><option value="not_sent">Provedor comprovou que não enviou; liberar nova tentativa</option></>}<option value="cancel">Encerrar sem reenviar</option></select></label>
              <label>Motivo e evidência<textarea name="note" minLength={10} maxLength={1000} rows={3} required placeholder="Informe a correção ou a consulta ao provedor, com data e identificador. Não inclua CPF, senha ou código de acesso." /></label>
              {row.status === "unknown" && <p>Sem comprovação do provedor, mantenha o resultado desconhecido. Confirme também que não existe envio em processamento.</p>}
            </AdminConfirmAction>}
            {row.status === "unknown" && !canRecover && <p>Somente um administrador pode conferir e recuperar resultados incertos.</p>}
            <details className="a2-delivery-details"><summary>Detalhes do envio</summary><p>Última atualização: {formatDateTime(row.updated_at)}{Object.entries(row.channel_outcomes).map(([channel, outcome]) => ` · ${channel === "email" ? "E-mail" : "WhatsApp"}: ${CHANNELS[outcome] ?? "a conferir"}`).join("")}</p>{row.reference_id && <p>Referência <code>{row.reference_id}</code></p>}<p>Identificador <code>{row.id}</code></p></details>
          </article>
        </li>;
      })}</ul>
      {(page > 1 || rows.length > 50) && <nav className="a2-delivery-pagination" aria-label="Páginas de entregas">{page > 1 && <Link className="a2-button" href={pageHref(page - 1)}>Anterior</Link>}<span>Página {page}</span>{rows.length > 50 && <Link className="a2-button" href={pageHref(page + 1)}>Próxima</Link>}</nav>}
    </AdminPanel>
    <details className="a2-delivery-rules"><summary>Regras de envio e recuperação</summary><ul><li>Falhas confirmadas têm até cinco tentativas automáticas, com uma hora de intervalo.</li><li>Resultado desconhecido exige conferência do administrador; aceitação pelo provedor indica que recebeu o pedido.</li><li>Promessas recebem lembrete na data combinada, contratos enquanto aguardam aceite e resumos mensais após o dia 3.</li></ul></details>
  </AdminScreen>;
}
