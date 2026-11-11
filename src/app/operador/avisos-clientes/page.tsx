import { Megaphone } from "lucide-react";
import { editCustomerAnnouncement, duplicateAnnouncement } from "@/app/actions/admin-management";
import { ActionMenu } from "@/components/action-menu";
import { SettingsSubmitButton } from "@/components/operator/settings-form";
import { createCustomerAnnouncement, deleteCustomerAnnouncement } from "@/app/actions/wave5";
import { ConfirmAction } from "@/components/confirm-action";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { formatDateTime } from "@/lib/ui/labels";

/** yyyy-mm-dd of an instant in Brazil time, for the date inputs. */
const brDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));

const TONES: Record<string, string> = { info: "Informação", aviso: "Atenção", promo: "Novidade / promoção" };

/** Announcements shown to every customer in the app (home banner and the Avisos screen). */
export default async function CustomerAnnouncementsPage({ searchParams }: { searchParams: Promise<{ criado?: string; removido?: string; editado?: string; duplicado?: string; erro?: string }> }) {
  const { client, membership } = await requireOperator();
  const canEdit = operatorCan(membership.operator_role ?? "admin", "admin");
  const params = await searchParams;
  const { data, error } = await client.from("customer_announcements").select("id, title, body, tone, visible_from, visible_until, created_at").order("visible_from", { ascending: false }).limit(100);
  const now = new Date().toISOString();
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Lojas</p><h1>Avisos no app do cliente</h1><p>O aviso mais recente aparece no início do app; todos ficam na tela Avisos. Use para horário de atendimento, feriados, alerta de golpe e novidades.</p></div></div>
    {params.duplicado && <div className="info-banner" role="status">Novo aviso agendado.</div>}
    {params.criado && <div className="info-banner" role="status">Aviso publicado.</div>}
    {params.removido && <div className="info-banner" role="status">Aviso removido.</div>}
    {params.editado && <div className="info-banner" role="status">Aviso atualizado.</div>}
    {params.erro && <ErrorNote>{params.erro === "permissao" ? "Só administradores publicam, editam ou removem avisos." : params.erro === "remover" ? "Não foi possível remover o aviso. Só administradores removem avisos; atualize a página e tente de novo." : params.erro === "salvar" ? "Não foi possível publicar o aviso agora. Tente de novo." : "Confira o título, o texto e as datas (a data final precisa ser depois da inicial)."}</ErrorNote>}
    {!canEdit && <p className="status-explainer mb-3">Só administradores publicam, editam ou removem avisos. Você pode ver os avisos abaixo.</p>}
    <div className="notice-compose">
    {canEdit ? <form action={createCustomerAnnouncement} className="detail-card decision-form">
      <div className="form-grid">
        <div className="form-field"><label htmlFor="ann-title">Título</label><input id="ann-title" name="title" required minLength={3} maxLength={120} /></div>
        <div className="form-field"><label htmlFor="ann-tone">Tipo</label><select id="ann-tone" name="tone" defaultValue="info">{Object.entries(TONES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
        <div className="form-field"><label htmlFor="ann-from">Mostrar a partir de</label><input id="ann-from" name="visible_from" type="date" /></div>
        <div className="form-field"><label htmlFor="ann-until">Até (opcional)</label><input id="ann-until" name="visible_until" type="date" /></div>
      </div>
      <div className="form-field"><label htmlFor="ann-body">Texto</label><textarea id="ann-body" name="body" rows={3} required minLength={3} maxLength={1500} /></div>
      <button className="button-primary" type="submit"><Megaphone size={14} /> Publicar aviso</button>
      <p className="form-microcopy !m-0">Sem data inicial, o aviso aparece na hora para todos os clientes.</p>
    </form> : <div />}
    {(() => { const live = (data ?? []).find((row) => row.visible_from <= now && (!row.visible_until || row.visible_until > now)); return <figure className="phone-preview" aria-label="Como o cliente vê no app">
      <div className="phone-screen"><span className="phone-notch" aria-hidden="true" /><small className="phone-app">CredMaisPay</small><p className="phone-hello">Olá, Maria</p>
        {live ? <div className={`phone-notice is-${live.tone}`}><strong>{live.title}</strong><span>{live.body}</span></div> : <div className="phone-notice is-empty"><strong>Nenhum aviso no ar</strong><span>O próximo aviso publicado aparece aqui, no início do app.</span></div>}
        <div className="phone-card" aria-hidden="true"><b>Próxima parcela</b><i /><i /></div><div className="phone-card" aria-hidden="true"><b>Minhas compras</b><i /></div></div>
      <figcaption>Prévia do início do app</figcaption></figure>; })()}
    </div>
    {error && <ErrorNote retry>Não foi possível carregar os avisos.</ErrorNote>}
    {!error && (data ?? []).length === 0 && <p className="empty-state">Nenhum aviso publicado.{canEdit ? " Use o formulário acima para publicar o primeiro." : ""}</p>}
    {(["no ar", "agendado", "encerrado"] as const).map((group) => { const rows = (data ?? []).filter((row) => (row.visible_from > now ? "agendado" : row.visible_until && row.visible_until <= now ? "encerrado" : "no ar") === group); return rows.length === 0 && group !== "no ar" ? null : <section key={group} className="notice-group" aria-label={group}><div className="watch-head"><h2>{group === "no ar" ? "No ar agora" : group === "agendado" ? "Agendados" : "Encerrados"}</h2><span>{rows.length}</span></div>{rows.length === 0 ? <p className="board-empty">Nenhum aviso no ar.</p> : <ul className="action-list">{rows.map((row) => {
      const state = row.visible_from > now ? "agendado" : row.visible_until && row.visible_until <= now ? "encerrado" : "no ar";
      return <li key={row.id} className="action-item">
        <div className="min-w-0"><strong>{row.title}</strong> <span className="tag-pill">{TONES[row.tone] ?? row.tone}</span> <span className="tag-pill">{state === "no ar" ? "Aparecendo agora" : state === "agendado" ? "Agendado" : "Encerrado"}</span><small>De {formatDateTime(row.visible_from)}{row.visible_until ? ` até ${formatDateTime(row.visible_until)}` : ""}</small><span className="block whitespace-pre-line text-sm">{row.body}</span></div>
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
    })}</ul>}</section>; })}
  </div>;
}
