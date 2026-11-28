import { editStoreAnnouncement, duplicateAnnouncement } from "@/app/actions/admin-management";
import { OperatorRelatedNav } from "@/components/operator/related-nav";
import { ActionMenu } from "@/components/action-menu";
import { SettingsSubmitButton } from "@/components/operator/settings-form";
import { cancelStoreAnnouncement } from "@/app/actions/operator-edits";
import { AnnouncementForm } from "./announcement-form";
import { AnnouncementPreview } from "./announcement-preview";
import { CountUp } from "@/components/operator/count-up";
import { CancelForm } from "@/components/cancel-form";
import { ErrorNote } from "@/components/ui";
import { ListPagination, positivePage } from "@/components/list-pagination";
import { selectAllPages } from "@/lib/queries/batch";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { formatDateTime } from "@/lib/ui/labels";
import { STORE_SEGMENTS } from "@/lib/store/registration";
import "./comunicados.css";

type Announcement = {
  id: string; title: string; body: string; audience: "all" | "segment" | "store";
  segment: string | null; store_id: string | null; created_at: string; visible_from: string;
  notified_at: string | null; cancelled_at: string | null; read_count: number; target_name: string | null; target_count: number;
};
type AnnouncementPage = {
  count: number; page: number; scheduled: number; cancelled: number; read_total: number; rows: Announcement[]; segments: string[];
};
const SEGMENTS = STORE_SEGMENTS;
/** "yyyy-mm-ddThh:mm" in Brazil time, for the datetime-local input. */
const brDateTime = (iso: string) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(new Date(iso)).replace(" ", "T");
const ERRORS: Record<string, string> = {
  editar: "Não foi possível salvar. Confira o título e o texto; a nova data só vale para comunicado agendado e precisa ser no futuro.",
  cancelar: "Não foi possível cancelar. Informe o motivo (3 a 300 caracteres) e confira se o comunicado já não foi cancelado.",
};

/** Announcements to all stores, a segment or one store: panel notice + optional e-mail, with read count. */
export default async function AnnouncementsPage({ searchParams }: { searchParams: Promise<{ enviado?: string; emails?: string; erro?: string; editado?: string; cancelado?: string; duplicado?: string; pagina?: string }> }) {
  const { client, user, membership } = await requireOperator();
  const canManage = operatorCan(membership.operator_role, "admin");
  const params = await searchParams;
  const now = new Date().toISOString();
  const [result, { data: storeRows, error: storesError }] = await Promise.all([
    client.rpc("operator_announcement_page", { p_page: Math.min(100_000, positivePage(params.pagina)) }),
    canManage
      ? selectAllPages<{ id: string; name: string; segment: string | null }>((from, to) => client.from("stores").select("id, name, segment")
        .eq("active", true).not("slug", "like", "loja-teste-qa-%").order("name").order("id").range(from, to), Infinity)
      : Promise.resolve({ data: [], error: null }),
  ]);
  const received = result.data as AnnouncementPage | null;
  const dashboard = !result.error && received && Array.isArray(received.rows) && Array.isArray(received.segments) ? received : null;
  const announcements = dashboard?.rows ?? [];
  const stores = storesError ? [] : storeRows;
  const segments = dashboard?.segments ?? [...new Set(stores.flatMap(store => store.segment ? [store.segment] : []))];

  return <div className="page-content ob-page cm-page">
    <header className="ob-hello">
      <div><p>Avisos que aparecem no painel das lojas (com notificação na hora) e, se quiser, por e-mail.</p><h1>Comunicados</h1></div>
    </header>
    <OperatorRelatedNav current="comunicados" role={membership.operator_role} />
    {params.enviado && <div className="info-banner" role="status">Comunicado publicado{Number(params.emails) ? ` e enviado por e-mail para ${params.emails} loja(s)` : ""}.</div>}
    {params.duplicado && <div className="info-banner" role="status">Nova publicação agendada. Leituras e notificações anteriores não foram copiadas.</div>}
    {Boolean(storesError) && <ErrorNote retry>Não foi possível carregar as opções de loja.</ErrorNote>}

    {canManage && <div className="task-workspace">
      <div className="task-split">
        <section className="ob-card" aria-labelledby="cm-new">
          <div className="ob-head"><div><h2 id="cm-new">Novo comunicado</h2><p>Ex.: novas taxas, horário de atendimento, campanhas. As lojas são avisadas na hora ou na data marcada.</p></div></div>
          <AnnouncementForm key={user.id} segments={segments} stores={stores ?? []} />
        </section>
        <aside className="ob-card ob-dark" aria-label="Prévia para as lojas">
          <div className="ob-head"><div><h2>Como a loja vai ver</h2><p>A prévia muda enquanto você escreve</p></div><span className="om-live" aria-hidden="true" /></div>
          <AnnouncementPreview stores={(stores ?? []).map((store) => ({ id: store.id, name: store.name, segment: store.segment }))} />
          <ul className="cm-stats om-stagger" aria-label="Resumo dos comunicados"><li><b>{dashboard ? <CountUp value={dashboard.count} /> : "—"}</b><span>comunicados</span></li><li><b>{dashboard ? <CountUp value={dashboard.scheduled} /> : "—"}</b><span>agendados</span></li><li><b>{dashboard ? <CountUp value={dashboard.read_total} /> : "—"}</b><span>leituras</span></li><li><b>{dashboard ? <CountUp value={dashboard.cancelled} /> : "—"}</b><span>cancelados</span></li></ul>
        </aside>
      </div>
    </div>}
    <section className="ob-card scroll-mt-24" id="comunicados-enviados">
      {params.editado && <div className="info-banner" role="status">Comunicado atualizado.</div>}
      {params.cancelado && <div className="info-banner" role="status">Comunicado cancelado. Ele saiu do painel das lojas.</div>}
      {params.erro && <ErrorNote>{ERRORS[params.erro] ?? "Confira o título, o texto e o público."}</ErrorNote>}
      <div className="ob-head"><div><h2>Enviados</h2><p>O número ao lado mostra quantas lojas leram e o tamanho atual do público.</p></div></div>
      {!dashboard ? <ErrorNote retry>Não foi possível carregar os comunicados.</ErrorNote> : announcements.length === 0 ? <div className="cm-empty"><strong>Nenhum comunicado ainda.</strong><span>{canManage ? "Escreva o primeiro no formulário acima. Ele aparece no painel das lojas e aqui você acompanha quantas leram." : "Os comunicados publicados para as lojas aparecerão aqui."}</span></div> : <ul className="action-list">{announcements.map((item) => <li key={item.id} className="action-item">
        <div className="min-w-0"><strong>{item.title}</strong><small>{Date.parse(item.visible_from) > Date.parse(item.created_at) + 60_000 ? `Agendado para ${formatDateTime(item.visible_from)}` : formatDateTime(item.created_at)} · {item.audience === "all" ? "Todas as lojas" : item.audience === "segment" ? `Segmento ${SEGMENTS[item.segment ?? ""] ?? item.segment}` : item.target_name ?? "Uma loja"}</small><p className="mt-1 text-[12px] whitespace-pre-wrap">{item.body}</p>
          {item.cancelled_at ? <span className="status-pill status-declined">Cancelado em {formatDateTime(item.cancelled_at)}</span> : canManage ? <ActionMenu title={item.title}>
            <details className="boleto-details"><summary className="cursor-pointer font-semibold text-brand disclosure-button">Editar</summary>
              <form action={editStoreAnnouncement} className="boleto-form">
                <input type="hidden" name="id" value={item.id} />
                <input type="hidden" name="pagina" value={dashboard.page} />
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
            <CancelForm action={cancelStoreAnnouncement} hidden={{ id: item.id, pagina: String(dashboard.page) }} summary="Cancelar comunicado" warning="O comunicado sai do painel das lojas (e, se agendado, não é enviado). Continua aqui no histórico." button="Cancelar comunicado" />
          </ActionMenu> : null}
          {canManage && <ActionMenu title={`Duplicar ${item.title}`} label="Nova publicação"><details><summary className="disclosure-button">Duplicar como nova publicação</summary><form action={duplicateAnnouncement} className="boleto-form"><input type="hidden" name="id" value={item.id} /><input type="hidden" name="pagina" value={dashboard.page} /><label>Publicar em (futuro)<input name="visible_from" type="datetime-local" required /></label><p className="form-microcopy">Cria um comunicado agendado com o mesmo texto e público; você pode revisar antes do envio.</p><SettingsSubmitButton className="button-secondary">Criar nova publicação</SettingsSubmitButton></form></details></ActionMenu>}
          </div>
        <span className="read-meter" title="Lojas que leram e público atual"><b>{item.read_count}/{item.target_count}</b><small>leram</small><i><em style={{ width: `${item.target_count ? Math.min(100, item.read_count / item.target_count * 100) : 0}%` }} /></i></span>
      </li>)}</ul>}
      {dashboard && <ListPagination page={dashboard.page} count={dashboard.count} pageSize={50}
        href={page => `/operador/comunicados?pagina=${page}#comunicados-enviados`} label="Páginas dos comunicados" />}
    </section>
  </div>;
}
