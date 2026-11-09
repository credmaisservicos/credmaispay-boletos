import { randomUUID } from "node:crypto";
import Link from "next/link";
import { requireStoreCan } from "@/lib/store/context";
import { AFTERSALE_KINDS } from "@/lib/store-modules";
import { addStoreAftersale } from "@/app/actions/store-modules";
import { ErrorNote } from "@/components/ui";
import { PendingSubmit } from "@/components/pending-submit";
import { formatCents, formatDateTime, todayInBrazil } from "@/lib/ui/labels";

type Event = { id: string; sale_id: string; kind: string; scheduled_on: string | null; notes: string; created_at: string };
export default async function StoreAftersalesPage({ searchParams }: { searchParams: Promise<{ venda?: string; salvo?: string; erro?: string }> }) {
  const { client, storeId } = await requireStoreCan("vender");
  const [params, salesResult] = await Promise.all([searchParams, client.from("sales").select("id, application_id, sale_amount_cents, status, created_at").eq("store_id", storeId).order("created_at", { ascending: false }).limit(200)]);
  const sales = salesResult.data ?? [];
  const [eventsResult, appsResult] = await Promise.all([
    sales.length ? client.from("store_aftersale_events").select("id, sale_id, kind, scheduled_on, notes, created_at").eq("store_id", storeId).in("sale_id", sales.map(item => item.id)).order("created_at", { ascending: false }).limit(1000) : Promise.resolve({ data: [], error: null }),
    sales.length ? client.from("applications").select("id, protocol, sale_description").in("id", sales.map(item => item.application_id)) : Promise.resolve({ data: [], error: null }),
  ]);
  const apps = new Map((appsResult.data ?? []).map(item => [item.id, item]));
  const events = (eventsResult.data ?? []) as Event[], selected = sales.find(item => item.id === params.venda);
  const error = salesResult.error || eventsResult.error || appsResult.error;
  return <div className="page-content store-list-page"><div className="page-heading"><div><p className="eyebrow">Relacionamento</p><h1>Pós-venda</h1><p>Acompanhe entregas, trocas e devoluções com histórico preservado.</p></div><Link className="button-secondary" href="/loja/solicitacoes">Ver solicitações</Link></div>
    <div className="info-banner">Os registros abaixo são operacionais. Dívida, estoque e dinheiro só mudam pelos fluxos autorizados. Para cancelar uma venda ou devolver valores, abra a compra e encaminhe o pedido à CredMaisPay.</div>
    {params.salvo && <p className="info-banner" role="status">Evento registrado no histórico.</p>}
    {params.erro && <ErrorNote>Não foi possível registrar. Confira o evento, a data e a descrição e tente novamente.</ErrorNote>}
    {error && <ErrorNote retry>Não foi possível consultar as vendas ou o histórico.</ErrorNote>}
    {params.venda && !selected && <ErrorNote>A venda escolhida não está disponível nesta lista.</ErrorNote>}
    {!error && !!sales.length && <section className="panel mb-4" id="registrar"><div className="panel-header"><h2>Registrar evento</h2></div><form action={addStoreAftersale} className="form-grid p-4 pt-0">
      <input type="hidden" name="request_key" value={randomUUID()} /><label className="form-field form-field-wide">Venda<select name="sale_id" required defaultValue={selected?.id ?? ""}><option value="">Selecione a venda</option>{sales.map(sale => <option key={sale.id} value={sale.id}>{apps.get(sale.application_id)?.protocol ?? sale.id.slice(0, 8)} · {apps.get(sale.application_id)?.sale_description ?? "Compra"}</option>)}</select></label>
      <label className="form-field">Evento<select name="kind" defaultValue="delivery_scheduled">{Object.entries(AFTERSALE_KINDS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label className="form-field">Data agendada (obrigatória para agendamento)<input name="scheduled_on" type="date" min={todayInBrazil()} /></label>
      <label className="form-field form-field-wide">Descrição<textarea name="notes" rows={3} minLength={3} maxLength={1000} required placeholder="Descreva o combinado ou o resultado do atendimento." /></label>
      <div className="inline-actions form-field-wide"><PendingSubmit className="button-primary">Registrar no histórico</PendingSubmit></div>
    </form></section>}
    {!error && !sales.length && <section className="panel mb-4"><div className="panel-header"><div><h2>Nenhuma venda disponível</h2><p>As vendas da loja aparecerão aqui para acompanhar a entrega e o atendimento.</p></div></div></section>}
    <section className="panel"><div className="panel-header"><div><h2>Vendas da loja</h2><p>Até 200 vendas recentes e 1.000 eventos. Abra a compra para o atendimento financeiro.</p></div></div><div className="complete-card-list p-4 pt-0">{!error && sales.map(sale => <article className="detail-card" key={sale.id}>
      <h3>{apps.get(sale.application_id)?.sale_description ?? "Compra"}</h3><p>{apps.get(sale.application_id)?.protocol} · {formatCents(Number(sale.sale_amount_cents))} · {sale.status === "cancelled" ? "Cancelada" : sale.status === "paid" ? "Quitada" : "Ativa"}</p>
      <div className="inline-actions"><Link className="button-primary" href={`/loja/pos-venda?venda=${sale.id}#registrar`}>Registrar evento</Link><Link className="button-secondary" href={`/loja/solicitacoes/${sale.application_id}`}>Abrir compra / pedir cancelamento</Link></div>
      <h4>Histórico de atendimento</h4>{events.filter(event => event.sale_id === sale.id).length === 0 && <p>Nenhum evento registrado.</p>}
      <ol>{events.filter(event => event.sale_id === sale.id).map(event => <li key={event.id}><strong>{AFTERSALE_KINDS[event.kind]}</strong> · {formatDateTime(event.created_at)}{event.scheduled_on ? ` · agendado para ${event.scheduled_on.split("-").reverse().join("/")}` : ""}<p className="whitespace-pre-wrap">{event.notes}</p></li>)}</ol>
    </article>)}</div></section>
  </div>;
}
