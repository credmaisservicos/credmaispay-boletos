import { Megaphone } from "lucide-react";
import { createCustomerAnnouncement, deleteCustomerAnnouncement } from "@/app/actions/wave5";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { formatDateTime } from "@/lib/ui/labels";

const TONES: Record<string, string> = { info: "Informação", aviso: "Atenção", promo: "Novidade / promoção" };

/** Announcements shown to every customer in the app (home banner and the Avisos screen). */
export default async function CustomerAnnouncementsPage({ searchParams }: { searchParams: Promise<{ criado?: string; removido?: string; erro?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const { data, error } = await client.from("customer_announcements").select("id, title, body, tone, visible_from, visible_until, created_at").order("visible_from", { ascending: false }).limit(100);
  const now = new Date().toISOString();
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Clientes</p><h1>Avisos no app do cliente</h1><p>O aviso mais recente aparece no início do app; todos ficam na tela Avisos. Use para horário de atendimento, feriados, alerta de golpe e novidades.</p></div></div>
    {params.criado && <div className="info-banner" role="status">Aviso publicado.</div>}
    {params.removido && <div className="info-banner" role="status">Aviso removido.</div>}
    {params.erro && <ErrorNote>{params.erro === "permissao" ? "Só quem cuida das configurações pode publicar avisos." : "Confira o título, o texto e as datas."}</ErrorNote>}
    <form action={createCustomerAnnouncement} className="detail-card decision-form mb-3">
      <div className="form-grid">
        <div className="form-field"><label htmlFor="ann-title">Título</label><input id="ann-title" name="title" required minLength={3} maxLength={120} /></div>
        <div className="form-field"><label htmlFor="ann-tone">Tipo</label><select id="ann-tone" name="tone" defaultValue="info">{Object.entries(TONES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
        <div className="form-field"><label htmlFor="ann-from">Mostrar a partir de</label><input id="ann-from" name="visible_from" type="date" /></div>
        <div className="form-field"><label htmlFor="ann-until">Até (opcional)</label><input id="ann-until" name="visible_until" type="date" /></div>
      </div>
      <div className="form-field"><label htmlFor="ann-body">Texto</label><textarea id="ann-body" name="body" rows={3} required minLength={3} maxLength={1500} /></div>
      <button className="button-primary" type="submit"><Megaphone size={14} /> Publicar aviso</button>
    </form>
    {error && <ErrorNote>Não foi possível carregar os avisos.</ErrorNote>}
    {!error && (data ?? []).length === 0 && <p className="empty-state">Nenhum aviso publicado.</p>}
    <ul className="action-list">{(data ?? []).map((row) => {
      const state = row.visible_from > now ? "agendado" : row.visible_until && row.visible_until <= now ? "encerrado" : "no ar";
      return <li key={row.id} className="action-item">
        <div className="min-w-0"><strong>{row.title}</strong> <span className="tag-pill">{TONES[row.tone] ?? row.tone}</span> <span className="tag-pill">{state}</span><small>De {formatDateTime(row.visible_from)}{row.visible_until ? ` até ${formatDateTime(row.visible_until)}` : ""}</small><span className="block whitespace-pre-line text-sm">{row.body}</span></div>
        <form action={deleteCustomerAnnouncement}><input type="hidden" name="id" value={row.id} /><button className="table-link" type="submit">Remover</button></form>
      </li>;
    })}</ul>
  </div>;
}
