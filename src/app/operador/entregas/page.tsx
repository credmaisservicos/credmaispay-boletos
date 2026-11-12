import { ModalAction } from "@/components/modal-action";
import Link from "next/link";
import { recoverOperationalDelivery } from "@/app/actions/delivery-recovery";
import { PendingSubmit } from "@/components/pending-submit";
import { ErrorNote, FilterChips } from "@/components/ui";
import { SegmentBar } from "@/components/charts";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { loadSaleContexts } from "@/lib/queries/billing";
import { selectByIds } from "@/lib/queries/batch";
import { formatDateTime } from "@/lib/ui/labels";

const FILTERS = {
  pendentes: { label: "Pendências", states: ["pending", "reserved", "sending", "failed", "unknown"] },
  incertas: { label: "Resultado desconhecido", states: ["unknown"] },
  falhas: { label: "Falhas confirmadas", states: ["failed"] },
  historico: { label: "Histórico", states: ["sent", "cancelled"] },
};
const STATES: Record<string, string> = { pending: "Nova tentativa liberada", reserved: "Reservada, sem envio iniciado", sending: "Envio iniciado", sent: "Aceita ou conferida", failed: "Falha confirmada", unknown: "Resultado desconhecido", cancelled: "Encerrada sem reenvio" };
const KINDS: Record<string, string> = { promise: "Promessa de pagamento", contract: "Lembrete de contrato", monthly: "Resumo mensal" };
const CHANNELS: Record<string, string> = { accepted: "aceito pelo provedor", failed: "falhou antes da aceitação", unknown: "resultado desconhecido", skipped: "sem destinatário" };
const ERRORS: Record<string, string> = { dados: "Confira os dados, escreva de 10 a 1.000 caracteres e confirme a operação.", alterada: "A rotina ou outro administrador atualizou esta entrega. Confira a situação atual antes de tentar novamente.", salvar: "Não foi possível registrar a recuperação. Atualize a página e tente novamente." };
const FAILURE: Record<string, string> = { no_recipient: "Nenhum destinatário disponível.", provider_rejected: "Canal indisponível, destinatário ausente ou pedido rejeitado antes da aceitação.", provider_unknown: "O provedor pode ter aceitado a mensagem. Conferência obrigatória antes de liberar outra tentativa.", interrupted: "A rotina perdeu a confirmação. Se o envio já havia começado, confira no provedor.", not_applicable: "Lembrete encerrado porque a promessa ou o contrato deixou de ser aplicável." };
type Delivery = { id: string; kind: string; reference_id: string | null; store_id: string | null; scope: string | null; report_month: string | null; cycle: number; status: string; attempts: number; error_code: string | null; created_at: string; updated_at: string; retry_after: string; channel_outcomes: Record<string, string> };

export default async function OperatorDeliveriesPage({ searchParams }: { searchParams: Promise<{ filtro?: string; pagina?: string; erro?: string; atualizada?: string }> }) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const filter = params.filtro && Object.hasOwn(FILTERS, params.filtro) ? params.filtro as keyof typeof FILTERS : "pendentes";
  const page = Math.max(1, Math.min(10000, Number.parseInt(params.pagina ?? "1", 10) || 1));
  const { data, error } = await client.from("operational_deliveries")
    .select("id,kind,reference_id,store_id,scope,report_month,cycle,status,attempts,error_code,created_at,updated_at,retry_after,channel_outcomes")
    .in("status", FILTERS[filter].states).order("created_at", { ascending: false }).order("id", { ascending: false })
    .range((page - 1) * 50, page * 50);
  const rows = (data ?? []) as Delivery[];
  const visible = rows.slice(0, 50);
  const [{ data: stores }, { data: contacts }] = await Promise.all([
    selectByIds<{ id: string; name: string }>(client, "stores", "id,name", visible.map((row) => row.store_id ?? "")),
    selectByIds<{ id: string; sale_id: string }>(client, "collection_contacts", "id,sale_id", visible.filter((row) => row.kind === "promise").map((row) => row.reference_id ?? "")),
  ]);
  const storeNames = new Map(stores.map((row) => [row.id, row.name]));
  const promiseSales = new Map(contacts.map((row) => [row.id, row.sale_id]));
  const sales = await loadSaleContexts(client, visible.map((row) => row.kind === "contract" ? row.reference_id ?? "" : promiseSales.get(row.reference_id ?? "") ?? ""));
  const counts = await Promise.all(Object.keys(STATES).map(async (state) => [state, (await client.from("operational_deliveries").select("id", { count: "exact", head: true }).eq("status", state)).count ?? 0] as const));
  const STATE_COLORS: Record<string, string> = { pending: "var(--chart-1)", reserved: "var(--chart-5)", sending: "var(--chart-3)", sent: "var(--chart-2)", failed: "var(--bad)", unknown: "var(--chart-4)", cancelled: "var(--muted)" };
  const canRecover = operatorCan(membership.operator_role ?? "admin", "admin");
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Sistema</p><h1>Entregas e recuperação</h1>
      <p>Promessas, contratos e resumos mensais. Aceitação pelo provedor não comprova leitura nem recebimento no aparelho. Códigos de login e os avisos antigos continuam em seus fluxos próprios.</p></div>
      <Link href="/operador/saude" className="button-secondary">Saúde do sistema</Link></div>
    {params.atualizada && <p className="info-banner" role="status">Conferência registrada. Uma tentativa liberada será processada pela próxima rotina, enquanto o lembrete ainda for aplicável.</p>}
    {params.erro && <ErrorNote>{ERRORS[params.erro] ?? ERRORS.salvar}</ErrorNote>}
    <section className="detail-card mb-3"><SegmentBar title="Todas as entregas por situação" caption={`${counts.reduce((sum, [, count]) => sum + count, 0)} no total`} parts={counts.map(([state, count]) => ({ label: STATES[state], value: count, display: String(count), color: STATE_COLORS[state] }))} /></section>
    <FilterChips active={filter} items={Object.entries(FILTERS).map(([key, item]) => ({ key, label: item.label, href: `/operador/entregas?filtro=${key}` }))} />
    <section className="panel">
      <div className="panel-header"><div><h2>{FILTERS[filter].label}</h2><p>Falhas certas permitem até cinco tentativas automáticas, com uma hora de intervalo. Resultado desconhecido exige conferência administrativa. Promessas só são lembradas no dia combinado; contratos, enquanto aguardam aceite. Resumos liberados podem ser recuperados depois do dia 3.</p></div></div>
      {error && <ErrorNote retry>Não foi possível carregar as entregas. Atualize a página.</ErrorNote>}
      {!error && rows.length === 0 && <p className="empty-state">Nenhuma entrega nesta página.</p>}
      {visible.map((row) => {
        const saleId = row.kind === "contract" ? row.reference_id : promiseSales.get(row.reference_id ?? "");
        const sale = saleId ? sales.get(saleId) : null;
        return <article className="border-t border-slate-100 p-5" key={row.id}>
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold">{KINDS[row.kind]}</h3>
          <p className="form-microcopy">{row.kind === "monthly" ? `${row.scope === "operator" ? "Operação" : "Loja"} · ${row.report_month?.slice(0, 7)}` : `Referência: ${row.reference_id}`}</p>
          {row.store_id && <p className="form-microcopy">{storeNames.get(row.store_id) ?? "Loja indisponível"}</p>}
          {sale && <Link className="table-link" href={`/operador/solicitacoes/${sale.applicationId}`}>{sale.customerName} · {sale.protocol}</Link>}
          <p className="form-microcopy">{formatDateTime(row.created_at)} · {row.attempts} tentativa(s){row.kind === "contract" ? ` · lembrete ${row.cycle} de 3` : ""}</p></div>
          <span className={`status-pill ${row.status === "unknown" || row.status === "failed" ? "is-warning" : ""}`}>{STATES[row.status]}</span></div>
        <p className="form-microcopy">Identificador no envio: <code>{row.id}</code></p>
        <p className="form-microcopy">Última atualização: {formatDateTime(row.updated_at)}{Object.entries(row.channel_outcomes).map(([channel, outcome]) => ` · ${channel === "email" ? "E-mail" : "WhatsApp"}: ${CHANNELS[outcome] ?? "a conferir"}`).join("")}</p>
        {row.error_code && <p className="form-microcopy">{FAILURE[row.error_code] ?? "Confira a operação antes de reenviar."}</p>}
        {row.status === "failed" && <p className="form-microcopy">{row.attempts < 5 ? `Próxima tentativa automática a partir de ${formatDateTime(row.retry_after)}.` : "Tentativas automáticas esgotadas. Um administrador pode corrigir a causa e liberar outra."}</p>}
        {canRecover && ["failed", "unknown"].includes(row.status) && <ModalAction label="Conferir e recuperar" title="Conferir e recuperar a entrega">
          <form action={recoverOperationalDelivery} className="boleto-form max-w-2xl">
            <input type="hidden" name="id" value={row.id} /><input type="hidden" name="updated_at" value={row.updated_at} />
            <label htmlFor={`outcome-${row.id}`}>Resultado da conferência</label>
            <select id={`outcome-${row.id}`} name="outcome" required defaultValue="">
              <option value="" disabled>Selecione o que foi comprovado</option>
              {row.status === "failed" ? <option value="retry">Causa corrigida; liberar nova tentativa</option> : <>
                <option value="sent">Provedor confirmou aceitação; registrar sem reenviar</option>
                <option value="not_sent">Provedor comprovou que não enviou; liberar nova tentativa</option>
              </>}
              <option value="cancel">Encerrar sem reenviar</option>
            </select>
            <label htmlFor={`note-${row.id}`}>Motivo e evidência da conferência</label>
            <textarea id={`note-${row.id}`} name="note" minLength={10} maxLength={1000} rows={3} required placeholder="Informe a correção ou a consulta ao provedor, com data e identificador. Não inclua CPF, senha, código de acesso nem o conteúdo da mensagem." />
            {row.status === "unknown" && <p className="form-microcopy">Sem comprovação do provedor, mantenha o resultado desconhecido. Liberar um envio incerto pode duplicar a mensagem. Confirme também que não há pedido ainda em processamento.</p>}
            <label className="cancel-confirm"><input type="checkbox" name="confirmed" value="yes" required /> Conferi a evidência e confirmo esta operação.</label>
            <PendingSubmit className="button-secondary min-h-11" pendingLabel="Registrando…">Registrar conferência</PendingSubmit>
          </form>
        </ModalAction>}
      </article>; })}
    </section>
    <nav className="inline-actions mt-4" aria-label="Páginas de entregas">
      {page > 1 && <Link className="button-secondary" href={`/operador/entregas?filtro=${filter}&pagina=${page - 1}`}>Anterior</Link>}
      <span className="form-microcopy">Página {page}</span>
      {!error && rows.length > 50 && <Link className="button-secondary" href={`/operador/entregas?filtro=${filter}&pagina=${page + 1}`}>Próxima</Link>}
    </nav>
  </div>;
}
