import { Megaphone } from "lucide-react";
import { createAnnouncement } from "@/app/actions/operator-tools";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { formatDateTime } from "@/lib/ui/labels";
import { STORE_SEGMENTS } from "@/lib/store/registration";

const SEGMENTS = STORE_SEGMENTS;

/** Announcements to all stores, a segment or one store: panel notice + optional e-mail, with read count. */
export default async function AnnouncementsPage({ searchParams }: { searchParams: Promise<{ enviado?: string; emails?: string; erro?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const [{ data: announcements }, { data: reads }, { data: stores }] = await Promise.all([
    client.from("store_announcements").select("id, title, body, audience, segment, store_id, created_at, visible_from").order("created_at", { ascending: false }).limit(50),
    client.from("store_announcement_reads").select("announcement_id, store_id"),
    client.from("stores").select("id, name, segment").eq("active", true).not("slug", "like", "loja-teste-qa-%").order("name").limit(500),
  ]);
  const segments = [...new Set((stores ?? []).map((store) => store.segment).filter(Boolean) as string[])];
  const storeName = new Map((stores ?? []).map((store) => [store.id, store.name]));
  const readStores = (id: string) => new Set((reads ?? []).filter((read) => read.announcement_id === id).map((read) => read.store_id)).size;
  const targetCount = (audience: string, segment: string | null) => audience === "all" ? (stores ?? []).length : audience === "segment" ? (stores ?? []).filter((store) => store.segment === segment).length : 1;

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Lojas</p><h1>Comunicados</h1><p>Avisos que aparecem no painel das lojas (com notificação na hora) e, se quiser, por e-mail.</p></div></div>
    {params.enviado && <div className="info-banner" role="status">Comunicado publicado{Number(params.emails) ? ` e enviado por e-mail para ${params.emails} loja(s)` : ""}.</div>}
    {params.erro && <ErrorNote>Confira o título, o texto e o público.</ErrorNote>}
    <section className="detail-card">
      <div className="form-panel-heading"><span className="form-step"><Megaphone size={15} /></span><div><h2>Novo comunicado</h2><p>Ex.: novas taxas, horário de atendimento, campanhas.</p></div></div>
      <form action={createAnnouncement} className="decision-form">
        <div className="form-field"><label htmlFor="ann-title">Título</label><input id="ann-title" name="title" required minLength={3} maxLength={120} /></div>
        <div className="form-field"><label htmlFor="ann-body">Mensagem</label><textarea id="ann-body" name="body" rows={5} required minLength={3} maxLength={4000} /></div>
        <div className="form-grid">
          <div className="form-field"><label htmlFor="ann-audience">Para quem</label><select id="ann-audience" name="audience" defaultValue="all"><option value="all">Todas as lojas</option><option value="segment">Um segmento</option><option value="store">Uma loja</option></select></div>
          <div className="form-field"><label htmlFor="ann-segment">Segmento (se escolhido)</label><select id="ann-segment" name="segment" defaultValue=""><option value="">—</option>{segments.map((segment) => <option key={segment} value={segment}>{SEGMENTS[segment] ?? segment}</option>)}</select></div>
          <div className="form-field"><label htmlFor="ann-store">Loja (se escolhida)</label><select id="ann-store" name="store_id" defaultValue=""><option value="">—</option>{(stores ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></div>
        </div>
        <div className="form-field"><label htmlFor="ann-when">Publicar em (opcional, para agendar)</label><input id="ann-when" name="visible_from" type="datetime-local" /></div>
        <label className="cancel-confirm"><input type="checkbox" name="email" value="yes" /> Enviar também por e-mail aos usuários das lojas (só para envio imediato)</label>
        <button className="button-primary" type="submit">Publicar comunicado</button>
      </form>
    </section>
    <section className="panel mt-3">
      <div className="panel-header"><div><h2>Enviados</h2><p>Lojas que leram / lojas que receberam</p></div></div>
      {(announcements ?? []).length === 0 ? <p className="empty-state">Nenhum comunicado ainda.</p> : <ul className="action-list">{(announcements ?? []).map((item) => <li key={item.id} className="action-item">
        <div className="min-w-0"><strong>{item.title}</strong><small>{Date.parse(item.visible_from) > Date.parse(item.created_at) + 60_000 ? `Agendado para ${formatDateTime(item.visible_from)}` : formatDateTime(item.created_at)} · {item.audience === "all" ? "Todas as lojas" : item.audience === "segment" ? `Segmento ${SEGMENTS[item.segment ?? ""] ?? item.segment}` : storeName.get(item.store_id ?? "") ?? "Uma loja"}</small><p className="mt-1 text-[12px] whitespace-pre-wrap">{item.body}</p></div>
        <span className="count-pill">{readStores(item.id)}/{targetCount(item.audience, item.segment)}</span>
      </li>)}</ul>}
    </section>
  </div>;
}
