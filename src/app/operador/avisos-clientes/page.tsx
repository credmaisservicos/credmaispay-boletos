import Link from "next/link";
import { Megaphone } from "lucide-react";
import { editCustomerAnnouncement, duplicateAnnouncement } from "@/app/actions/admin-management";
import { ActionMenu } from "@/components/action-menu";
import { SettingsSubmitButton } from "@/components/operator/settings-form";
import { createCustomerAnnouncement, deleteCustomerAnnouncement } from "@/app/actions/wave5";
import { ConfirmAction } from "@/components/confirm-action";
import { ErrorNote } from "@/components/ui";
import { ListPagination, positivePage } from "@/components/list-pagination";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { formatDateTime } from "@/lib/ui/labels";
import { CustomerNoticePreview } from "./notice-preview";
import { CountUp } from "@/components/operator/count-up";
import "./avisos-clientes.css";

/** yyyy-mm-dd of an instant in Brazil time, for the date inputs. */
const brDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));

const TONES: Record<string, string> = { info: "Informação", aviso: "Atenção", promo: "Novidade / promoção" };

/** Announcements shown to every customer in the app (home banner and the Avisos screen). */
export default async function CustomerAnnouncementsPage({ searchParams }: { searchParams: Promise<{ criado?: string; removido?: string; editado?: string; duplicado?: string; erro?: string; pagina?: string }> }) {
  const { client, membership } = await requireOperator();
  const canEdit = operatorCan(membership.operator_role, "admin");
  const params = await searchParams;
  const now = new Date().toISOString();
  const page = positivePage(params.pagina), pageSize = 50;
  const [{ data, count, error }, { data: visible, count: liveCount, error: liveError }, { count: scheduledCount, error: scheduledError }] = await Promise.all([
    client.from("customer_announcements").select("id, title, body, tone, visible_from, visible_until", { count: "exact" })
      .order("visible_from", { ascending: false }).order("id").range((page - 1) * pageSize, page * pageSize - 1),
    client.from("customer_announcements").select("title, body, tone", { count: "exact" })
      .lte("visible_from", now).or(`visible_until.is.null,visible_until.gt.${now}`).order("visible_from", { ascending: false }).order("id").limit(1),
    client.from("customer_announcements").select("id", { count: "exact", head: true }).gt("visible_from", now),
  ]);
  const live = visible?.[0] ?? null;
  const emptyPage = page > 1 && (error?.code === "PGRST103" || (!error && !data?.length));
  return <div className="page-content ob-page av-page">
    <header className="ob-hello task-workspace">
      <div><p>O aviso mais recente aparece no início do app; todos ficam na tela Avisos. Use para horário de atendimento, feriados, alerta de golpe e novidades.</p><h1>Avisos no app do cliente</h1></div>
      <ul className="av-counts" aria-label="Resumo dos avisos"><li><b>{liveCount == null ? "—" : <CountUp value={liveCount} />}</b><span>no ar</span></li><li><b>{scheduledCount == null ? "—" : <CountUp value={scheduledCount} />}</b><span>agendados</span></li><li><b>{count == null ? "—" : <CountUp value={count} />}</b><span>no total</span></li></ul>
    </header>
    {params.duplicado && <div className="info-banner" role="status">Novo aviso agendado.</div>}
    {params.criado && <div className="info-banner" role="status">Aviso publicado.</div>}
    {params.removido && <div className="info-banner" role="status">Aviso removido.</div>}
    {params.editado && <div className="info-banner" role="status">Aviso atualizado.</div>}
    {params.erro && <ErrorNote>{params.erro === "permissao" ? "Só administradores publicam, editam ou removem avisos." : params.erro === "remover" ? "Não foi possível remover o aviso. Só administradores removem avisos; atualize a página e tente de novo." : params.erro === "salvar" ? "Não foi possível publicar o aviso agora. Tente de novo." : "Confira o título, o texto e as datas (a data final precisa ser depois da inicial)."}</ErrorNote>}
    {!canEdit && <p className="status-explainer mb-3">A prévia mostra o aviso atual. Administradores podem publicar, editar e remover avisos.</p>}
    <div className="task-workspace">
      <div className="task-split av-compose">
      {canEdit ? <form action={createCustomerAnnouncement} id="cust-ann-form" className="ob-card decision-form">
        <div className="form-grid">
          <div className="form-field"><label htmlFor="ann-title">Título</label><input id="ann-title" name="title" required minLength={3} maxLength={120} /></div>
          <div className="form-field"><label htmlFor="ann-tone">Tipo</label><select id="ann-tone" name="tone" defaultValue="info">{Object.entries(TONES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
          <div className="form-field"><label htmlFor="ann-from">Mostrar a partir de</label><input id="ann-from" name="visible_from" type="date" /></div>
          <div className="form-field"><label htmlFor="ann-until">Até (opcional)</label><input id="ann-until" name="visible_until" type="date" /></div>
        </div>
        <div className="form-field"><label htmlFor="ann-body">Texto</label><textarea id="ann-body" name="body" rows={3} required minLength={3} maxLength={1500} /></div>
        <button className="button-primary" type="submit"><Megaphone size={14} /> Publicar aviso</button>
        <p className="form-microcopy !m-0">Datas do horário de Brasília. Sem início definido, o aviso aparece na hora para todos os clientes. Sem data final, fica disponível até ser removido.</p>
      </form> : null}
      {liveError ? <ErrorNote retry>Não foi possível carregar o aviso no ar.</ErrorNote> : <CustomerNoticePreview live={live} />}
      </div>
    </div>
    {emptyPage ? <p className="ob-quiet">Nenhum aviso nesta página. <Link className="table-link" href="/operador/avisos-clientes">Primeira página</Link></p>
      : error && <ErrorNote retry>Não foi possível carregar os avisos.</ErrorNote>}
    {scheduledError && <ErrorNote retry>Não foi possível contar os avisos agendados.</ErrorNote>}
    {!error && !emptyPage && count === 0 && <div className="ob-card av-empty"><strong>Nenhum aviso publicado.</strong><span>{canEdit ? "Escreva o primeiro no formulário acima e veja na prévia como o cliente vai ver." : "Quando um administrador publicar, o aviso aparece aqui."}</span></div>}
    {(["no ar", "agendado", "encerrado"] as const).map((group) => { const rows = (data ?? []).filter((row) => (row.visible_from > now ? "agendado" : row.visible_until && row.visible_until <= now ? "encerrado" : "no ar") === group); return rows.length === 0 ? null : <section key={group} className="ob-card notice-group" aria-label={group}><div className="watch-head"><h2>{group === "no ar" ? "No ar agora" : group === "agendado" ? "Agendados" : "Encerrados"}</h2><span>{rows.length}</span></div><ul className="action-list">{rows.map((row) => {
      const state = row.visible_from > now ? "agendado" : row.visible_until && row.visible_until <= now ? "encerrado" : "no ar";
      return <li key={row.id} className="action-item">
        <div className="min-w-0"><strong>{row.title}</strong> <span className="tag-pill">{TONES[row.tone] ?? row.tone}</span> <span className="tag-pill">{state === "no ar" ? "Aparecendo agora" : state === "agendado" ? "Agendado" : "Encerrado"}</span><small>De {formatDateTime(row.visible_from)}{row.visible_until ? ` até ${formatDateTime(row.visible_until)}` : " · sem data final"}</small><span className="block whitespace-pre-line text-sm">{row.body}</span></div>
        {canEdit && <ActionMenu title={row.title}>
          <details className="boleto-details"><summary className="cursor-pointer font-semibold text-brand disclosure-button">Editar</summary>
            <form action={editCustomerAnnouncement} className="boleto-form">
              <input type="hidden" name="id" value={row.id} />
              <label>Título<input name="title" defaultValue={row.title} required minLength={3} maxLength={120} /></label>
              <label>Texto<textarea name="body" defaultValue={row.body} rows={3} required minLength={3} maxLength={1500} /></label>
              <label>Tipo<select name="tone" defaultValue={row.tone}>{Object.entries(TONES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
              <label>Mostrar a partir de<input name="visible_from" type="date" defaultValue={brDay(row.visible_from)} required /></label>
              <label>Até (opcional)<input name="visible_until" type="date" defaultValue={row.visible_until ? brDay(row.visible_until) : ""} /></label>
              <button className="button-primary !min-h-9" type="submit">Salvar alterações</button>
            </form>
          </details>
          <details><summary className="disclosure-button">Duplicar aviso</summary><form action={duplicateAnnouncement} className="boleto-form"><input type="hidden" name="id" value={row.id} /><input type="hidden" name="customer" value="yes" /><label>Mostrar em (futuro)<input name="visible_from" type="datetime-local" required /></label><p className="form-microcopy">Cria outro aviso agendado, sem copiar a data final anterior.</p><SettingsSubmitButton className="button-secondary">Criar novo aviso</SettingsSubmitButton></form></details>
          <ConfirmAction action={deleteCustomerAnnouncement} hidden={{ id: row.id }} label="Remover" warning="O aviso sai do app de todos os clientes." confirmLabel="Confirmo a remoção do aviso" />
        </ActionMenu>}
      </li>;
    })}</ul></section>; })}
    {!error && !emptyPage && count != null && <ListPagination page={page} count={count} pageSize={pageSize}
      href={(next) => `/operador/avisos-clientes?pagina=${next}`} label="Páginas de avisos no app do cliente" />}
  </div>;
}
