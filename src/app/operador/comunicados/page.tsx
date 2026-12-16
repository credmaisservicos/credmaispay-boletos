import { AdminAlert, AdminBadge, AdminHeading, AdminMetric, AdminMetrics, AdminPanel, AdminPagination, AdminScreen } from "@/components/operator/admin-ui";
import { OperatorAnnouncementComposer } from "./operator-announcement-composer";
import { OperatorAnnouncementHistoryActions } from "./operator-announcement-history-actions";
import { selectAllPages } from "@/lib/queries/batch";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { formatDateTime } from "@/lib/ui/labels";
import { STORE_SEGMENTS } from "@/lib/store/registration";
import "./operator-announcements.css";

type Announcement = { id: string; title: string; body: string; audience: "all" | "segment" | "store"; segment: string | null; store_id: string | null; created_at: string; visible_from: string; notified_at: string | null; cancelled_at: string | null; read_count: number; target_name: string | null; target_count: number };
type AnnouncementPage = { count: number; page: number; scheduled: number; cancelled: number; read_total: number; rows: Announcement[]; segments: string[] };
type Store = { id: string; name: string; segment: string | null };
const positivePage = (value?: string) => typeof value === "string" && /^\d{1,7}$/.test(value) ? Math.max(1, Math.min(100_000, Number(value))) : 1;
const ERRORS: Record<string, string> = {
  editar: "Não foi possível salvar. Confira o título e o texto; a data de publicação precisa ser futura.",
  cancelar: "Não foi possível cancelar. Informe o motivo (3 a 300 caracteres) e confira se o comunicado já não foi cancelado.",
};

export default async function AnnouncementsPage({ searchParams }: { searchParams: Promise<{ enviado?: string; emails?: string; erro?: string; editado?: string; cancelado?: string; duplicado?: string; pagina?: string }> }) {
  const { client, user, membership } = await requireOperator();
  const canManage = operatorCan(membership.operator_role, "admin");
  const params = await searchParams;
  const now = new Date().toISOString();
  const [result, { data: storeRows, error: storesError }] = await Promise.all([
    client.rpc("operator_announcement_page", { p_page: positivePage(params.pagina) }),
    canManage ? selectAllPages<Store>((from, to) => client.from("stores").select("id, name, segment")
      .eq("active", true).not("slug", "like", "loja-teste-qa-%").order("name").order("id").range(from, to), Infinity)
      : Promise.resolve({ data: [] as Store[], error: null }),
  ]);
  const received = result.data as AnnouncementPage | null;
  const dashboard = !result.error && received && Array.isArray(received.rows) && Array.isArray(received.segments) ? received : null;
  const announcements = dashboard?.rows ?? [];
  const stores = storesError ? [] : storeRows;
  const segments = dashboard?.segments ?? [...new Set(stores.flatMap((store) => store.segment ? [store.segment] : []))];

  return <AdminScreen>
    <AdminHeading title="Comunicados" description="Publique avisos no painel das lojas e acompanhe alcance e leituras." />
    {params.enviado && <AdminAlert tone="success">Comunicado publicado{Number(params.emails) ? `; e-mail enviado para ${params.emails} loja(s).` : "."}</AdminAlert>}
    {params.duplicado && <AdminAlert tone="success">Nova publicação agendada. Leituras e notificações anteriores não foram copiadas.</AdminAlert>}
    {params.editado && <AdminAlert tone="success">Comunicado atualizado.</AdminAlert>}
    {params.cancelado && <AdminAlert>Comunicado cancelado e removido do painel das lojas.</AdminAlert>}
    {params.erro && <AdminAlert tone="danger">{ERRORS[params.erro] ?? "Confira o título, o texto e o público."}</AdminAlert>}
    {storesError && <AdminAlert tone="warning">Não foi possível carregar as lojas para escolher o público.</AdminAlert>}
    {!dashboard && <AdminAlert tone="danger">Não foi possível carregar os comunicados.</AdminAlert>}
    <AdminMetrics>
      <AdminMetric label="Publicações" value={dashboard?.count ?? "—"} />
      <AdminMetric label="Agendadas" value={dashboard?.scheduled ?? "—"} />
      <AdminMetric label="Leituras" value={dashboard?.read_total ?? "—"} />
      <AdminMetric label="Canceladas" value={dashboard?.cancelled ?? "—"} />
    </AdminMetrics>
    {canManage && <AdminPanel title="Novo comunicado" description="Defina a mensagem, o público e quando publicar.">
      <OperatorAnnouncementComposer key={user.id} segments={segments} stores={stores} />
    </AdminPanel>}
    {storesError && <AdminAlert tone="warning">A lista de lojas está indisponível. Ainda é possível publicar para todas as lojas.</AdminAlert>}
    <div id="historico"><AdminPanel title="Histórico" description="Leituras em relação ao tamanho atual do público.">
      {!dashboard ? null : announcements.length === 0 ? <div className="a2-empty"><strong>Nenhum comunicado ainda</strong><p>{canManage ? "Crie o primeiro comunicado acima para avisar as lojas." : "Os comunicados publicados aparecerão aqui."}</p></div> : <ul className="a2-announcement-list">{announcements.map((item) => {
        const scheduled = Date.parse(item.visible_from) > Date.parse(item.created_at) + 60_000;
        const audience = item.audience === "all" ? "Todas as lojas" : item.audience === "segment" ? `Segmento: ${STORE_SEGMENTS[item.segment ?? ""] ?? item.segment}` : item.target_name ?? "Uma loja";
        const percent = item.target_count ? Math.min(100, item.read_count / item.target_count * 100) : 0;
        return <li key={item.id}>
          <article className="a2-announcement-record">
            <header><div><h3>{item.title}</h3><p>{scheduled ? `Agendado para ${formatDateTime(item.visible_from)}` : formatDateTime(item.created_at)} · {audience}</p></div>
              {item.cancelled_at ? <AdminBadge tone="danger">Cancelado</AdminBadge> : scheduled ? <AdminBadge tone="info">Agendado</AdminBadge> : <AdminBadge tone="success">Publicado</AdminBadge>}
            </header>
            <p className="a2-announcement-body">{item.body}</p>
            <div className="a2-announcement-read" aria-label={`${item.read_count} de ${item.target_count} lojas leram`}><div><strong>{item.read_count}/{item.target_count}</strong><span>lojas leram</span></div><span className="a2-announcement-track"><i style={{ width: `${percent}%` }} /></span></div>
            {item.cancelled_at && <p className="a2-announcement-meta">Cancelado em {formatDateTime(item.cancelled_at)}</p>}
            {!item.cancelled_at && canManage && <OperatorAnnouncementHistoryActions item={item} page={dashboard.page} now={now} stores={stores} segments={segments} />}
          </article>
        </li>;
      })}</ul>}
      {dashboard && <AdminPagination page={dashboard.page} count={dashboard.count} pageSize={50} href={(page) => `/operador/comunicados?pagina=${page}#historico`} label="Páginas dos comunicados" />}
    </AdminPanel></div>
  </AdminScreen>;
}
