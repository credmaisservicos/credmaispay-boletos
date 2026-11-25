import { ModalAction } from "@/components/modal-action";
import { FieldHomeFocus } from "@/components/field-home-focus";
import { ErrorNote } from "@/components/ui";
import Link from "next/link";
import { FilePlus2, Phone, UserPlus, Users } from "lucide-react";
import { coordinatorSaveSeller } from "@/app/actions/field";
import { requireRole } from "@/lib/auth/access";
import { queryText } from "@/lib/ui/search-params.mjs";
import { APPLICATION_STATUS_LABELS, formatCents, formatDateTime } from "@/lib/ui/labels";

type Form = { id: string; created_at: string; name: string; store: string; agent: string; amount_cents: number | null; pre_status: string; application_status: string | null; sale_cents: number | null; sale_status: string | null };
type Member = { id: string; name: string; phone: string | null; active: boolean; rate_bps: number; forms_month: number; sales_month: number; sales_month_cents: number };
type Late = { customer: string; phone: string; store: string; agent: string; days: number; count: number; amount_cents: number };
type Panel = {
  me: { name: string; kind: "coordinator" | "seller"; rate_bps: number; override_bps: number; seller_rate_bps: number };
  team: Member[]; forms: Form[]; late: Late[];
  commission: { pending_cents: number; month_cents: number; paid_cents: number };
};

const PRE_LABELS: Record<string, string> = { new: "Enviada à loja", opened: "Recebida pela loja", converted: "Loja preparando proposta", discarded: "Descartada pela loja" };
const percent = (bps: number) => `${(bps / 100).toLocaleString("pt-BR")}%`;

function stage(form: Form): { label: string; tone: string } {
  if (form.sale_status) return form.sale_status === "cancelled" ? { label: "Venda cancelada", tone: "is-bad" } : { label: `Venda feita · ${formatCents(Number(form.sale_cents))}`, tone: "is-good" };
  if (form.application_status) {
    const tone = form.application_status === "approved" ? "is-good" : ["rejected", "cancelled"].includes(form.application_status) ? "is-bad" : "is-info";
    return { label: APPLICATION_STATUS_LABELS[form.application_status] ?? form.application_status, tone };
  }
  return { label: PRE_LABELS[form.pre_status] ?? form.pre_status, tone: form.pre_status === "discarded" ? "is-bad" : "" };
}

/** Street team home: month goal and next visits first, then commission, the team (coordinator), the forms sent and the late customers. */
const TEAM_MESSAGES: Record<string, string> = { ok: "Equipe atualizada. Quem é novo recebe um e-mail para criar a senha.", dados: "Confira o nome e o e-mail.", outro: "Este e-mail já é usado em outro painel. Use outro e-mail.", erro: "Não foi possível salvar. Tente de novo." };

const FORMS_STEP = 25, FORMS_MAX = 500;

export default async function FieldHome({ searchParams }: { searchParams: Promise<{ equipe?: string | string[]; fichas?: string | string[] }> }) {
  const { client } = await requireRole(["field_agent"]);
  const query = await searchParams;
  const equipe = queryText(query.equipe);
  // "Carregar mais": ?fichas=50, 75… (multiples of 25, up to 500); the RPC returns one extra row to tell if there is more.
  const asked = Number(queryText(query.fichas, 4));
  const formsLimit = Number.isInteger(asked) && asked >= FORMS_STEP ? Math.min(FORMS_MAX, Math.ceil(asked / FORMS_STEP) * FORMS_STEP) : FORMS_STEP;
  const [{ data, error }, { data: pagedForms, error: formsError }] = await Promise.all([client.rpc("field_panel"), client.rpc("field_forms_page", { p_limit: formsLimit })]);
  if (error || !data) return <section className="capp-card"><ErrorNote retry>Não foi possível carregar seu painel.</ErrorNote></section>;
  const panel = data as Panel;
  const coordinator = panel.me.kind === "coordinator";
  // Before the migration (or in preview) the panel sample is the fallback, without "carregar mais".
  const paged = !formsError && Array.isArray(pagedForms);
  const forms = paged ? (pagedForms as Form[]).slice(0, formsLimit) : panel.forms;
  const moreForms = paged && (pagedForms as Form[]).length > formsLimit && formsLimit < FORMS_MAX;
  return <div className="ob-page">
    <div className="ob-hello om-rise">
      <div><p>{coordinator ? "Coordenador" : "Vendedor"}</p><h1>Olá, {panel.me.name.split(" ")[0]}</h1></div>
      <div className="ob-acts"><Link className="ob-btn is-dark" href="/rua/nova"><FilePlus2 size={18} aria-hidden /> Nova ficha de cliente</Link><Link className="ob-btn" href="/rua/agenda?retorno=today">Retornos de hoje</Link></div>
    </div>

    <FieldHomeFocus />

    <section className="ob-card" aria-labelledby="rua-forms-title">
      <div className="ob-head"><h2 id="rua-forms-title">Fichas enviadas</h2><span className="ob-chip is-on">{forms.length}{moreForms ? "+" : ""}</span></div>
      {formsError && <ErrorNote retry>A lista completa está indisponível. Abaixo estão apenas as fichas que o resumo conseguiu carregar.</ErrorNote>}
      {forms.length === 0 ? <div className="rua-empty"><strong>Nenhuma ficha ainda</strong>Toque em “Nova ficha de cliente” para enviar a primeira à loja.<Link href="/rua/nova" className="ob-btn is-dark">Nova ficha de cliente</Link></div>
        : <div className="rua-list">{forms.map((form) => {
          const current = stage(form);
          return <div key={form.id} className="rua-row" id={`ficha-${form.id}`}>
            <span className="rua-main"><strong>{form.name}</strong>
              <small>{form.store} · {formatDateTime(form.created_at)}{coordinator ? ` · ${form.agent}` : ""} · Ref. {form.id.slice(0, 8).toUpperCase()}</small></span>
            <span className={`rua-pill ${current.tone}`}>{current.label}</span>
          </div>;
        })}</div>}
      {moreForms && <Link className="ob-btn" href={`/rua?fichas=${formsLimit + FORMS_STEP}#rua-forms-title`} scroll={false}>Carregar mais fichas</Link>}
    </section>

    <section className="ob-card" aria-labelledby="rua-commission-title">
      <div className="ob-head"><h2 id="rua-commission-title">Comissão a receber</h2><Link className="rua-link" href="/rua/comissoes">Ver extrato</Link></div>
      <strong className="ob-big">{formatCents(Number(panel.commission.pending_cents))}</strong>
      <div className="rua-money"><div><small>Neste mês</small><b>{formatCents(Number(panel.commission.month_cents))}</b></div><div><small>Já pago</small><b>{formatCents(Number(panel.commission.paid_cents))}</b></div></div>
      <p className="rua-empty">Sua comissão: {percent(panel.me.rate_bps)} de cada venda feita{coordinator && panel.me.override_bps > 0 ? ` · ${percent(panel.me.override_bps)} sobre as vendas da equipe` : ""}.</p>
    </section>

    {coordinator && <section className="ob-card" aria-labelledby="rua-team-title">
      <div className="ob-head"><h2 id="rua-team-title"><Users size={16} className="inline" aria-hidden /> Minha equipe</h2></div>
      {equipe && <p className={`capp-toast ${equipe === "ok" ? "" : "is-bad"}`} role="status">{Object.hasOwn(TEAM_MESSAGES, equipe) ? TEAM_MESSAGES[equipe] : TEAM_MESSAGES.erro}</p>}
      {panel.team.length === 0 ? <p className="rua-empty">Nenhum vendedor na sua equipe ainda. Adicione abaixo.</p>
        : <div className="rua-list">{panel.team.map((member) => <div key={member.id} className="rua-row">
          <span className="rua-main"><strong>{member.name}{member.active ? "" : " (desativado)"}</strong>
            <small>Este mês: {member.forms_month} ficha(s) · {member.sales_month} venda(s) · {formatCents(Number(member.sales_month_cents))}</small></span>
          <ModalAction label={member.active ? "Desativar" : "Reativar"} title="Acesso do vendedor" tone="danger">
            <form action={coordinatorSaveSeller}>
              <input type="hidden" name="user_id" value={member.id} /><input type="hidden" name="full_name" value={member.name} /><input type="hidden" name="phone" value={member.phone ?? ""} />
              <input type="hidden" name="active" value={member.active ? "false" : "true"} />
              <button className="capp-button is-secondary" type="submit">Confirmar: {member.active ? "desativar" : "reativar"} {member.name.split(" ")[0]}</button>
            </form>
          </ModalAction>
        </div>)}</div>}
      <details className="capp-card">
        <summary className="capp-form-title disclosure-button"><UserPlus size={16} className="inline" aria-hidden /> Adicionar vendedor</summary>
        <form action={coordinatorSaveSeller} className="capp-form">
          <label htmlFor="s-name">Nome</label><input id="s-name" name="full_name" required minLength={3} maxLength={120} />
          <label htmlFor="s-email">E-mail (ele recebe o convite)</label><input id="s-email" name="email" type="email" required />
          <label htmlFor="s-phone">Celular</label><input id="s-phone" name="phone" type="tel" inputMode="tel" />
          <p className="capp-muted">Comissão do vendedor: {percent(panel.me.seller_rate_bps)} de cada venda (definida pela CredMaisPay).</p>
          <button className="capp-button" type="submit">Adicionar vendedor</button>
        </form>
      </details>
    </section>}

    <section className="ob-card" aria-labelledby="rua-late-title">
      <div className="ob-head"><h2 id="rua-late-title">Clientes em atraso{coordinator ? " da equipe" : ""}</h2><span className="ob-chip is-on">{panel.late.length}</span></div>
      {panel.late.length === 0 ? <p className="rua-empty">Nenhum cliente em atraso.</p>
        : <div className="rua-list">{panel.late.map((late, index) => <div key={`${late.customer}-${late.store}-${index}`} className="rua-row">
          <span className="rua-main"><strong>{late.customer}</strong>
            <small>{late.store}{coordinator ? ` · ${late.agent}` : ""} · {late.count} parcela(s) · {formatCents(Number(late.amount_cents))}</small></span>
          <span className="rua-pill is-bad">{late.days} dia(s)</span>
          {late.phone && <a className="rua-icon-btn" href={`tel:${late.phone}`} aria-label={`Ligar para ${late.customer}`}><Phone size={18} aria-hidden /></a>}
        </div>)}</div>}
      <p className="rua-empty">A cobrança oficial é feita pela CredMaisPay. Se falar com o cliente, lembre do boleto no app dele.</p>
    </section>
  </div>;
}
