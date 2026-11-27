import { TableScroll } from "@/components/ui/data-table";
import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FinanceSummary } from "@/components/finance-workspace";
import { ListPagination } from "@/components/list-pagination";
import { ErrorNote } from "@/components/ui";
import { loadSaleContexts } from "@/lib/queries/billing";
import type { Database } from "@/lib/supabase/database.types";
import { formatCents, formatDateTime, formatDay, formatMonth } from "@/lib/ui/labels";
import { loadRecovery, readRecoveryPeriod, recoveryHref, RECOVERY_PAGE_SIZE, RECOVERY_VIEWS, type RecoveryView } from "./portfolio";

export async function RecoveryPanel({ client, period, view, page, today }: {
  client: SupabaseClient<Database>;
  period: ReturnType<typeof readRecoveryPeriod>;
  view: RecoveryView | null;
  page: number;
  today: string;
}) {
  const { summary, rows, count, error } = await loadRecovery(client, period, view, page);
  const sales = view && rows.length ? await loadSaleContexts(client, rows.map((row) => row.sale_id)) : null;
  const href = (selected?: RecoveryView, next?: number) => recoveryHref(period.month, selected, next);

  return <section id="recuperacao" className="ob-card scroll-mt-28" aria-labelledby="recuperacao-titulo">
    <div className="ob-head"><div><h2 id="recuperacao-titulo">Perdas e recuperação</h2><p>Todas as lojas · {formatMonth(period.from)} · horário de Brasília</p></div>
      <form action="/operador/vencidas#recuperacao" method="get" className="vc-filters">
        {view && <input type="hidden" name="visao" value={view} />}
        <label className="vc-store" htmlFor="mes-recuperacao">Mês de referência<input id="mes-recuperacao" name="mes" type="month" defaultValue={period.month} max={today.slice(0, 7)} required /></label>
        <button className="ob-btn" type="submit">Consultar mês</button>
      </form>
    </div>
    <FinanceSummary label={`Perdas e recuperação de ${formatMonth(period.from)}`} metrics={[
      { label: "Marcadas como perda no mês", value: summary ? formatCents(Number(summary.written_off_cents)) : "Indisponível", detail: summary ? `${summary.written_off_count} parcela(s) pela data da marcação` : undefined, href: href("perdas") },
      { label: "Recuperadas no mês", value: summary ? formatCents(Number(summary.recovered_cents)) : "Indisponível", detail: summary ? `${summary.recovered_count} parcela(s) recebida(s) pela data do pagamento` : undefined, href: href("recuperadas") },
    ]} />
    <div className="vc-loss-balance"><div><strong>Perdas ainda em aberto</strong><p className="ob-quiet">Saldo atual de todos os meses</p></div><Link className="ob-chip" href={href("saldo-perdas")}>{summary ? formatCents(Number(summary.open_cents)) : "Saldo indisponível"} · Consultar parcelas</Link></div>
    <p className="ob-quiet">O relatório considera as parcelas que ainda têm marca de perda. A dívida segue em cobrança enquanto estiver em aberto.</p>
    {view && <section aria-labelledby="lista-recuperacao" className="vc-recovery-list">
      <div className="ob-head"><div><h3 id="lista-recuperacao">{RECOVERY_VIEWS[view].label}</h3><p>{view === "saldo-perdas" ? "Posição atual, de todos os meses" : formatMonth(period.from)} · {count === null ? "contagem indisponível" : `${count} parcela(s)`}</p></div>
        <Link className="ob-btn" href={href()}>Fechar detalhes</Link></div>
      {error ? <ErrorNote retry>Não foi possível carregar as parcelas deste recorte.</ErrorNote> : rows.length === 0 && page === 1 ? <p className="ob-ghost">Nenhuma parcela neste recorte.</p> : null}
      {rows.length > 0 && <TableScroll label={RECOVERY_VIEWS[view].label} className="vc-scroll"><table className="vc-table" aria-label={RECOVERY_VIEWS[view].label}>
        <thead><tr><th scope="col">Cliente e loja</th><th scope="col">Parcela</th><th scope="col">Marcada como perda</th>{view === "recuperadas" && <th scope="col">Pago em</th>}<th scope="col">Valor {view === "recuperadas" ? "recebido" : "original"}</th><th scope="col"><span className="screen-reader-only">Consultar venda</span></th></tr></thead>
        <tbody>{rows.map((row) => {
          const sale = sales?.get(row.sale_id);
          const amount = view === "recuperadas" ? row.paid_amount_cents ?? row.amount_cents : row.amount_cents;
          return <tr key={row.id}>
            <td>{sale?.customerName ?? "Cliente"}<small>{row.stores?.name ?? "Loja"}{sale?.protocol ? ` · ${sale.protocol}` : ""}</small></td>
            <td>{row.installment_number}<small>Vencimento {formatDay(row.due_on)}</small></td>
            <td>{row.written_off_at ? formatDateTime(row.written_off_at) : "—"}</td>
            {view === "recuperadas" && <td>{row.paid_at ? formatDateTime(row.paid_at) : "—"}</td>}
            <td className="vc-amount">{formatCents(Number(amount))}</td>
            <td>{sale && <Link className="ob-chip" href={`/operador/solicitacoes/${sale.applicationId}?aba=venda#venda`}>Consultar venda</Link>}</td>
          </tr>;
        })}</tbody>
      </table></TableScroll>}
      {error?.code === "PGRST103" && page > 1 && <Link className="ob-btn" href={href(view)}>Voltar à primeira página</Link>}
      {!error && count !== null && <ListPagination page={page} count={count} pageSize={RECOVERY_PAGE_SIZE} href={(next) => href(view, next)} label="Páginas das parcelas em recuperação" />}
    </section>}
  </section>;
}
