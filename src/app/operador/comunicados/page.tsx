import { editStoreAnnouncement, duplicateAnnouncement } from "@/app/actions/admin-management";
import { ActionMenu } from "@/components/action-menu";
import { SettingsSubmitButton } from "@/components/operator/settings-form";
import { Megaphone } from "lucide-react";
import { cancelStoreAnnouncement } from "@/app/actions/operator-edits";
import { createAnnouncement } from "@/app/actions/operator-tools";
import { CancelForm } from "@/components/cancel-form";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { formatDateTime } from "@/lib/ui/labels";
import { STORE_SEGMENTS } from "@/lib/store/registration";

const SEGMENTS = STORE_SEGMENTS;
/** "yyyy-mm-ddThh:mm" in Brazil time, for the datetime-local input. */
const brDateTime = (iso: string) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(new Date(iso)).replace(" ", "T");
const ERRORS: Record<string, string> = {
  editar: "Não foi possível salvar. Confira o título e o texto; a nova data só vale para comunicado agendado e precisa ser no futuro.",
  cancelar: "Não foi possível cancelar. Informe o motivo (3 a 300 caracteres) e confira se o comunicado já não foi cancelado.",
};

/** Announcements to all stores, a segment or one store: panel notice + optional e-mail, with read count. */
export default async function AnnouncementsPage({ searchParams }: { searchParams: Promise<{ enviado?: string; emails?: string; erro?: string; editado?: string; cancelado?: string; duplicado?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const now = new Date().toISOString();
  const [{ data: announcements, error }, { data: stores }] = await Promise.all([
    client.from("store_announcements").select("id, title, body, audience, segment, store_id, created_at, visible_from, notified_at, cancelled_at").order("created_at", { ascending: false }).limit(50),
    client.from("stores").select("id, name, segment").eq("active", true).not("slug", "like", "loja-teste-qa-%").order("name").limit(500),
  ]);
  // One query per announcement: a single unfiltered read list is cut at 1000 rows and undercounts.
  const reads = (await Promise.all((announcements ?? []).map((item) => client.from("store_announcement_reads").select("announcement_id, store_id").eq("announcement_id", item.id)))).flatMap((result) => result.data ?? []);
  const segments = [...new Set((stores ?? []).map((store) => store.segment).filter(Boolean) as string[])];
  const storeName = new Map((stores ?? []).map((store) => [store.id, store.name]));
  const readStores = (id: string) => new Set(reads.filter((read) => read.announcement_id === id).map((read) => read.store_id)).size;
  const targetCount = (audience: string, segment: string | null) => audience === "all" ? (stores ?? []).length : audience === "segment" ? (stores ?? []).filter((store) => store.segment === segment).length : 1;

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Lojas</p><h1>Comunicados</h1><p>Avisos que aparecem no painel das lojas (com notificação na hora) e, se quiser, por e-mail.</p></div></div>
    {params.enviado && <div className="info-banner" role="status">Comunicado publicado{Number(params.emails) ? ` e enviado por e-mail para ${params.emails} loja(s)` : ""}.</div>}
    {params.duplicado && <div className="info-banner" role="status">Nova publicação agendada. Leituras e notificações anteriores não foram copiadas.</div>}
    {params.editado && <div className="info-banner" role="status">Comunicado atualizado.</div>}
    {params.cancelado && <div className="info-banner" role="status">Comunicado cancelado. Ele saiu do painel das lojas.</div>}
    {params.erro && <ErrorNote>{ERRORS[params.erro] ?? "Confira o título, o texto e o público."}</ErrorNote>}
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
        <p className="form-microcopy !m-0">Sem data, as lojas recebem na hora. Com data, recebem no horário marcado.</p>
      </form>
    </section>
    <section className="panel mt-3">
      <div className="panel-header"><div><h2>Enviados</h2><p>O número ao lado mostra lojas que leram / lojas que receberam{(announcements ?? []).length === 50 ? ". Mostrando os 50 mais recentes." : "."}</p></div></div>
      {error ? <ErrorNote retry>Não foi possível carregar os comunicados.</ErrorNote> : (announcements ?? []).length === 0 ? <p className="empty-state">Nenhum comunicado ainda. Use o formulário acima para avisar as lojas.</p> : <ul className="action-list">{(announcements ?? []).map((item) => <li key={item.id} className="action-item">
        <div className="min-w-0"><strong>{item.title}</strong><small>{Date.parse(item.visible_from) > Date.parse(item.created_at) + 60_000 ? `Agendado para ${formatDateTime(item.visible_from)}` : formatDateTime(item.created_at)} · {item.audience === "all" ? "Todas as lojas" : item.audience === "segment" ? `Segmento ${SEGMENTS[item.segment ?? ""] ?? item.segment}` : storeName.get(item.store_id ?? "") ?? "Uma loja"}</small><p className="mt-1 text-[12px] whitespace-pre-wrap">{item.body}</p>
          {item.cancelled_at ? <span className="status-pill status-declined">Cancelado em {formatDateTime(item.cancelled_at)}</span> : <ActionMenu title={item.title}>
            <details className="boleto-details"><summary className="cursor-pointer font-semibold text-brand disclosure-button">Editar</summary>
              <form action={editStoreAnnouncement} className="boleto-form">
                <input type="hidden" name="id" value={item.id} />
                <label>Título<input name="title" defaultValue={item.title} required minLength={3} maxLength={120} /></label>
                <label>Mensagem<textarea name="body" defaultValue={item.body} rows={4} required minLength={3} maxLength={4000} /></label>
                {!item.notified_at && <input type="hidden" name="original_from" value={brDateTime(item.visible_from)} />}
                {!item.notified_at && <label>Publicar em<input name="visible_from" type="datetime-local" defaultValue={brDateTime(item.visible_from)} /></label>}
                {!item.notified_at && item.visible_from > now && <>
                  <label>Público<select name="audience" defaultValue={item.audience}><option value="all">Todas as lojas</option><option value="segment">Um segmento</option><option value="store">Uma loja</option></select></label>
                  <label>Segmento<select name="segment" defaultValue={item.segment ?? ""}><option value="">—</option>{segments.map(key => <option key={key} value={key}>{SEGMENTS[key] ?? key}</option>)}</select></label>
                  <label>Loja<select name="store_id" defaultValue={item.store_id ?? ""}><option value="">—</option>{(stores ?? []).map(store => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
                </>}
                <p className="form-microcopy !m-0">{item.notified_at ? "Já publicado: as lojas veem o texto novo, sem nova notificação." : "Ainda agendado: as lojas são avisadas na data marcada."}</p>
                <button className="button-primary !min-h-9" type="submit">Salvar alterações</button>
              </form>
            </details>
            <CancelForm action={cancelStoreAnnouncement} hidden={{ id: item.id }} summary="Cancelar comunicado" warning="O comunicado sai do painel das lojas (e, se agendado, não é enviado). Continua aqui no histórico." button="Cancelar comunicado" />
          </ActionMenu>}
          <ActionMenu title={`Duplicar ${item.title}`} label="Nova publicação"><details><summary className="disclosure-button">Duplicar como nova publicação</summary><form action={duplicateAnnouncement} className="boleto-form"><input type="hidden" name="id" value={item.id} /><label>Publicar em (futuro)<input name="visible_from" type="datetime-local" required /></label><p className="form-microcopy">Cria um comunicado agendado com o mesmo texto e público; você pode revisar antes do envio.</p><SettingsSubmitButton className="button-secondary">Criar nova publicação</SettingsSubmitButton></form></details></ActionMenu>
          </div>
        <span className="count-pill" title="Lojas que leram / lojas que receberam">{readStores(item.id)}/{targetCount(item.audience, item.segment)}</span>
      </li>)}</ul>}
    </section>
  </div>;
}
