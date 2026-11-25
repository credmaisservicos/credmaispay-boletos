import Link from "next/link";
import { ArrowUpRight, HeartPulse, Image as ImageIcon, Megaphone, Store } from "lucide-react";
import { SupportInbox, TICKET_CATEGORIES } from "@/components/support";
import { requireOperator } from "@/lib/operator/context";
import "./support.css";

const clock = () => Date.now();

export default async function OperatorSupportPage({ searchParams }: { searchParams: Promise<{ filtro?: string; erro?: string; solicitacao?: string; q?: string; pagina?: string; loja?: string; categoria?: string; anexo?: string }> }) {
  const { client, user } = await requireOperator();
  const params = await searchParams;
  const applicationId = params.solicitacao && /^[0-9a-f-]{36}$/i.test(params.solicitacao) ? params.solicitacao : undefined;
  // Light counts for the bento cards; the ticket list itself stays in SupportInbox.
  const now = clock();
  const monthStart = `${new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(now).slice(0, 8)}01T00:00:00-03:00`;
  const count = (status: string) => client.from("support_tickets").select("id", { count: "exact", head: true }).eq("status", status);
  const [{ data: stores }, { count: waitingUs, error: waitingError }, { count: waitingStore, error: storeError }, { count: closedMonth, error: closedError }, { count: activeStores, error: activeError }, { data: liveRows, error: liveError }, { data: askRows, error: askError }, { data: topicRows, error: topicError }, { data: materials, error: materialError }] = await Promise.all([
    client.from("stores").select("id, name").order("name").limit(500),
    count("open"),
    count("answered"),
    client.from("support_tickets").select("id", { count: "exact", head: true }).eq("status", "closed").gte("closed_at", monthStart),
    client.from("stores").select("id", { count: "exact", head: true }).eq("active", true),
    client.from("support_tickets").select("store_id").neq("status", "closed").limit(2000),
    client.from("support_tickets").select("store_id").eq("opened_by_operator", false).gte("created_at", new Date(now - 30 * 864e5).toISOString()).limit(2000),
    client.from("support_tickets").select("category").gte("created_at", new Date(now - 30 * 864e5).toISOString()).limit(2000),
    client.from("marketing_materials").select("id, title, kind").eq("active", true).order("created_at", { ascending: false }).limit(4),
  ]);
  const topics = new Map<string, number>();
  for (const row of topicRows ?? []) topics.set(row.category, (topics.get(row.category) ?? 0) + 1);
  const topTopics = [...topics].sort((a, b) => b[1] - a[1]), topicMax = Math.max(1, ...topTopics.map(([, total]) => total));
  const shown = (value: number | null, failed: unknown) => failed || value == null ? "—" : value;
  const open = waitingError || storeError ? "—" : (waitingUs ?? 0) + (waitingStore ?? 0);
  const withOpen = liveError ? null : new Set((liveRows ?? []).map((row) => row.store_id)).size;
  const storeName = new Map((stores ?? []).map((store) => [store.id, store.name]));
  const asks = new Map<string, number>();
  for (const row of askRows ?? []) asks.set(row.store_id, (asks.get(row.store_id) ?? 0) + 1);
  const top = [...asks].sort((a, b) => b[1] - a[1]).slice(0, 5), topMax = Math.max(1, ...top.map(([, total]) => total));
  const kpis = <>
    <article className="ob-card sp-k1"><span className="ob-label">Conversas abertas</span><div className="ob-kpi"><div><span className="ob-big">{open}</span><small>com as lojas</small></div></div></article>
    <article className="ob-card sp-k2"><span className="ob-label">Aguardando você</span><div className="ob-kpi"><div><span className="ob-big">{shown(waitingUs, waitingError)}</span><small>loja escreveu por último</small></div></div></article>
    <article className="ob-card sp-k3"><span className="ob-label">Lojas ativas</span><div className="ob-kpi"><div><span className="ob-big">{shown(activeStores, activeError)}</span><small>{withOpen === null ? "—" : withOpen} com conversa aberta</small></div></div></article>
    <article className="ob-card sp-k4"><span className="ob-label">Resolvidas no mês</span><div className="ob-kpi"><div><span className="ob-big">{shown(closedMonth, closedError)}</span><small>chamados encerrados</small></div></div></article>
  </>;
  const insights = <>
    <details className="ob-card sp-stores"><summary className="disclosure-button">Lojas que mais pedem ajuda · 30 dias</summary><p className="ob-quiet">Chamados abertos pelas lojas</p>
      {askError ? <div className="ob-ghost">Não foi possível carregar este bloco.</div> : top.length === 0 ? <div className="ob-ghost">Nenhuma loja abriu chamado nos últimos 30 dias. As que mais pedirem ajuda aparecem aqui.</div>
        : <ul className="ob-bars">{top.map(([id, total]) => <li key={id}><Link href={`/operador/suporte?filtro=todos&loja=${id}`}><span>{storeName.get(id) ?? "Loja"}</span><span className="ob-track"><i style={{ width: `${Math.round(total / topMax * 100)}%` }} /></span><b>{total}</b></Link></li>)}</ul>}
      <p className="ob-quiet">Muitos pedidos da mesma loja indicam treinamento ou cadastro a revisar.</p></details>
    <article className="ob-card sp-help"><div className="ob-head"><h2>Atalhos</h2></div>
      <ul className="ob-list">
        <li><Link href="/operador/saude-lojas"><span className="ob-ico"><HeartPulse size={14} aria-hidden="true" /></span><span className="ob-txt"><strong>Saúde das lojas</strong><small>Veja quem precisa de acompanhamento</small></span></Link></li>
        <li><Link href="/operador/lojas"><span className="ob-ico"><Store size={14} aria-hidden="true" /></span><span className="ob-txt"><strong>Lojas</strong><small>Cadastro e contatos</small></span></Link></li>
        <li><Link href="/operador/comunicados"><span className="ob-ico"><Megaphone size={14} aria-hidden="true" /></span><span className="ob-txt"><strong>Comunicados</strong><small>Avise todas as lojas de uma vez</small></span></Link></li>
      </ul></article>
    <article className="ob-card sp-topics"><div className="ob-head"><div><h2>Assuntos frequentes</h2><p>Chamados por assunto</p></div><span className="ob-chip">30 dias</span></div>
      {topicError ? <div className="ob-ghost">Não foi possível carregar este bloco.</div> : topTopics.length === 0 ? <div className="ob-ghost">Nenhum chamado nos últimos 30 dias. Os assuntos mais comuns aparecem aqui.</div>
        : <ul className="ob-bars">{topTopics.map(([key, total]) => <li key={key}><Link href={`/operador/suporte?filtro=todos&categoria=${key}`}><span>{TICKET_CATEGORIES[key] ?? key}</span><span className="ob-track"><i style={{ width: `${Math.round(total / topicMax * 100)}%` }} /></span><b>{total}</b></Link></li>)}</ul>}</article>
    <details className="ob-card sp-mat"><summary className="disclosure-button">Material para enviar</summary><div className="ob-head"><Link className="ob-arrow" href="/operador/materiais" aria-label="Abrir materiais"><ArrowUpRight size={16} aria-hidden="true" /></Link></div>
      {materialError ? <div className="ob-ghost">Não foi possível carregar este bloco.</div> : (materials ?? []).length === 0 ? <div className="ob-ghost">Nenhum material ativo. Cadastre em Materiais.</div>
        : <ul className="ob-list">{(materials ?? []).map((item) => <li key={item.id}><Link href="/operador/materiais"><span className="ob-ico"><ImageIcon size={14} aria-hidden="true" /></span><span className="ob-txt"><strong>{item.title}</strong><small>{item.kind}</small></span></Link></li>)}</ul>}
      <p className="ob-quiet">A loja vê estes materiais em Materiais, no menu da loja (<code>/loja/materiais</code>).</p></details>
  </>;
  return <SupportInbox client={client} area="operator" userId={user.id} filter={params.filtro} error={params.erro} applicationId={applicationId} stores={stores ?? []} search={params.q} page={params.pagina} storeId={params.loja} category={params.categoria} kpis={kpis} insights={insights} />;
}
