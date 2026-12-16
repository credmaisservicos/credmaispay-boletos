import Link from "next/link";
import { Copy, Megaphone, Pencil, Trash2 } from "lucide-react";
import { editCustomerAnnouncement, duplicateAnnouncement } from "@/app/actions/admin-management";
import { createCustomerAnnouncement, deleteCustomerAnnouncement } from "@/app/actions/wave5";
import { AdminAlert, AdminBadge, AdminEmpty, AdminHeading, AdminMetric, AdminMetrics, AdminPagination, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { AdminNoticePreview } from "@/components/operator/admin-notice-preview";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { formatDateTime } from "@/lib/ui/labels";

const brDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));
const TONES: Record<string, string> = { info: "Informação", aviso: "Atenção", promo: "Novidade ou promoção" };
const PAGE_SIZE = 50;

export default async function CustomerAnnouncementsPage({ searchParams }: { searchParams: Promise<{ criado?: string; removido?: string; editado?: string; duplicado?: string; erro?: string; pagina?: string }> }) {
  const { client, membership } = await requireOperator();
  const canEdit = operatorCan(membership.operator_role, "admin");
  const params = await searchParams;
  const now = new Date().toISOString();
  const requestedPage = Number(params.pagina ?? 1);
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 100_000) : 1;
  const [{ data, count, error }, { data: visible, count: liveCount, error: liveError }, { count: scheduledCount, error: scheduledError }] = await Promise.all([
    client.from("customer_announcements").select("id, title, body, tone, visible_from, visible_until", { count: "exact" }).order("visible_from", { ascending: false }).order("id").range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
    client.from("customer_announcements").select("title, body, tone", { count: "exact" }).lte("visible_from", now).or(`visible_until.is.null,visible_until.gt.${now}`).order("visible_from", { ascending: false }).order("id").limit(1),
    client.from("customer_announcements").select("id", { count: "exact", head: true }).gt("visible_from", now),
  ]);
  const live = visible?.[0] ?? null;
  const emptyPage = page > 1 && (error?.code === "PGRST103" || (!error && !data?.length));
  const rows = data ?? [];
  const groups = (["no ar", "agendado", "encerrado"] as const).map((group) => ({
    group,
    rows: rows.filter((row) => (row.visible_from > now ? "agendado" : row.visible_until && row.visible_until <= now ? "encerrado" : "no ar") === group),
  }));

  return <AdminScreen>
    <AdminHeading title="Avisos no app do cliente" description="Publique horário, feriados, alertas e novidades que aparecem para todos os clientes." />
    <AdminMetrics>
      <AdminMetric label="No ar agora" value={liveCount ?? "—"} />
      <AdminMetric label="Agendados" value={scheduledCount ?? "—"} />
      <AdminMetric label="Avisos cadastrados" value={count ?? "—"} />
    </AdminMetrics>
    {params.duplicado && <AdminAlert tone="success">Novo aviso agendado.</AdminAlert>}
    {params.criado && <AdminAlert tone="success">Aviso publicado.</AdminAlert>}
    {params.removido && <AdminAlert tone="success">Aviso removido.</AdminAlert>}
    {params.editado && <AdminAlert tone="success">Aviso atualizado.</AdminAlert>}
    {params.erro && <AdminAlert tone="danger">{params.erro === "permissao" ? "Somente administradores podem gerenciar avisos." : params.erro === "remover" ? "Não foi possível remover o aviso. Atualize e tente novamente." : params.erro === "salvar" ? "Não foi possível publicar o aviso." : "Confira título, texto e datas. A data final precisa ser posterior à inicial."}</AdminAlert>}
    {!canEdit && <AdminAlert tone="info">Você pode consultar a prévia. A publicação é restrita a administradores.</AdminAlert>}

    <div className="a2-notice-workspace">
      {canEdit && <AdminPanel title="Criar aviso" description="O aviso começa a aparecer na data escolhida. Deixe o início vazio para publicar agora.">
        <form action={createCustomerAnnouncement} className="a2-notice-form" id="customer-notice-form">
          <div className="a2-notice-fields">
            <label className="a2-field">Título<input name="title" required minLength={3} maxLength={120} /></label>
            <label className="a2-field">Tipo<select name="tone" defaultValue="info">{Object.entries(TONES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
            <label className="a2-field">Mostrar a partir de<input name="visible_from" type="date" /></label>
            <label className="a2-field">Mostrar até (opcional)<input name="visible_until" type="date" /></label>
          </div>
          <label className="a2-field">Texto<textarea name="body" rows={3} required minLength={3} maxLength={1500} /></label>
          <p className="a2-helptext">Datas no horário de Brasília. Sem data final, o aviso permanece até ser removido.</p>
          <AdminSubmit><Megaphone size={14} aria-hidden="true" /> Publicar aviso</AdminSubmit>
        </form>
      </AdminPanel>}
      {liveError ? <AdminAlert tone="warning">Não foi possível carregar o aviso que está no ar.</AdminAlert> : <AdminNoticePreview live={live} />}
    </div>

    {emptyPage && <AdminEmpty title="Não há avisos nesta página" action={<Link href="/operador/avisos-clientes">Voltar à primeira página</Link>} />}
    {error && <AdminAlert tone="danger">Não foi possível carregar a lista de avisos.</AdminAlert>}
    {scheduledError && <AdminAlert tone="warning">A contagem de avisos agendados está indisponível.</AdminAlert>}
    {!error && !emptyPage && count === 0 && <AdminEmpty title="Nenhum aviso cadastrado" description={canEdit ? "Use o formulário acima para publicar o primeiro." : "Os avisos publicados aparecerão aqui."} />}

    {!error && groups.map(({ group, rows: items }) => items.length ? <AdminPanel key={group} title={group === "no ar" ? "No ar agora" : group === "agendado" ? "Agendados" : "Encerrados"} description={`${items.length} aviso(s) nesta página`}>
      <ul className="a2-notice-list">{items.map((row) => {
        const state = group === "no ar" ? "Aparecendo para clientes" : group === "agendado" ? "Agendado" : "Encerrado";
        return <li key={row.id}>
          <div className="a2-notice-copy"><div className="a2-badge-row"><AdminBadge>{TONES[row.tone] ?? row.tone}</AdminBadge><AdminBadge tone={group === "no ar" ? "success" : group === "agendado" ? "info" : "neutral"}>{state}</AdminBadge></div>
            <strong>{row.title}</strong><small>De {formatDateTime(row.visible_from)}{row.visible_until ? ` · até ${formatDateTime(row.visible_until)}` : " · sem data final"}</small><p>{row.body}</p>
          </div>
          {canEdit && <details className="a2-notice-actions"><summary aria-label={`Ações: ${row.title}`}>Ações</summary><div>
            <details><summary><Pencil size={13} /> Editar</summary><form action={editCustomerAnnouncement} className="a2-notice-form"><input type="hidden" name="id" value={row.id} />
              <label className="a2-field">Título<input name="title" defaultValue={row.title} required minLength={3} maxLength={120} /></label>
              <label className="a2-field">Texto<textarea name="body" defaultValue={row.body} rows={3} required minLength={3} maxLength={1500} /></label>
              <label className="a2-field">Tipo<select name="tone" defaultValue={row.tone}>{Object.entries(TONES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
              <label className="a2-field">Mostrar a partir de<input name="visible_from" type="date" defaultValue={brDay(row.visible_from)} required /></label>
              <label className="a2-field">Mostrar até (opcional)<input name="visible_until" type="date" defaultValue={row.visible_until ? brDay(row.visible_until) : ""} /></label>
              <AdminSubmit className="is-secondary">Salvar alterações</AdminSubmit>
            </form></details>
            <details><summary><Copy size={13} /> Agendar cópia</summary><form action={duplicateAnnouncement} className="a2-notice-form"><input type="hidden" name="id" value={row.id} /><input type="hidden" name="customer" value="yes" />
              <label className="a2-field">Mostrar em<input name="visible_from" type="datetime-local" required /></label><p className="a2-helptext">A cópia não herda a data final deste aviso.</p><AdminSubmit className="is-secondary">Criar cópia</AdminSubmit>
            </form></details>
            <details className="is-danger"><summary><Trash2 size={13} /> Remover</summary><form action={deleteCustomerAnnouncement}><input type="hidden" name="id" value={row.id} /><p>O aviso será retirado do app de todos os clientes.</p><label><input type="checkbox" name="confirm" required /> Confirmo a remoção deste aviso</label><AdminSubmit className="is-secondary">Confirmar remoção</AdminSubmit></form></details>
          </div></details>}
        </li>;
      })}</ul>
    </AdminPanel> : null)}
    {!error && !emptyPage && count != null && <AdminPagination page={page} count={count} pageSize={PAGE_SIZE} href={(next) => `/operador/avisos-clientes?pagina=${next}`} label="Páginas de avisos" />}
  </AdminScreen>;
}
