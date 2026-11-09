import { FieldCommercialAlerts } from "@/components/commercial-alerts";
import Link from "next/link";
import { FieldModuleNav } from "./oportunidades/customer-field-modules-ui";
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

const PRE_LABELS: Record<string, string> = { new: "Enviada à loja", opened: "Loja abriu a ficha", converted: "Loja preenchendo", discarded: "Descartada pela loja" };
const percent = (bps: number) => `${(bps / 100).toLocaleString("pt-BR")}%`;

function stage(form: Form): { label: string; tone: string } {
  if (form.sale_status) return form.sale_status === "cancelled" ? { label: "Venda cancelada", tone: "is-bad" } : { label: `Venda feita · ${formatCents(Number(form.sale_cents))}`, tone: "is-good" };
  if (form.application_status) {
    const tone = form.application_status === "approved" ? "is-good" : ["rejected", "cancelled"].includes(form.application_status) ? "is-bad" : "is-info";
    return { label: APPLICATION_STATUS_LABELS[form.application_status] ?? form.application_status, tone };
  }
  return { label: PRE_LABELS[form.pre_status] ?? form.pre_status, tone: form.pre_status === "discarded" ? "is-bad" : "" };
}

/** Street team home: commission, the team (coordinator), the forms sent and the late customers. */
const TEAM_MESSAGES: Record<string, string> = { ok: "Equipe atualizada. Quem é novo recebe um e-mail para criar a senha.", dados: "Confira o nome e o e-mail.", outro: "Este e-mail já é usado em outro painel. Use outro e-mail.", erro: "Não foi possível salvar. Tente de novo." };

export default async function FieldHome({ searchParams }: { searchParams: Promise<{ equipe?: string | string[] }> }) {
  const { client } = await requireRole(["field_agent"]);
  const equipe = queryText((await searchParams).equipe);
  const { data, error } = await client.rpc("field_panel");
  if (error || !data) return <section className="capp-card"><p role="alert">Não foi possível carregar seu painel. Tente de novo em instantes.</p></section>;
  const panel = data as Panel;
  const coordinator = panel.me.kind === "coordinator";
  return <>
    <section className="capp-hero">
      <p className="capp-hero-hello">Olá, {panel.me.name.split(" ")[0]} · {coordinator ? "Coordenador" : "Vendedor"}</p>
      <strong className="capp-hero-title">{formatCents(Number(panel.commission.pending_cents))}</strong>
      <span>Comissão a receber. Neste mês: {formatCents(Number(panel.commission.month_cents))} · Já pago: {formatCents(Number(panel.commission.paid_cents))}</span>
      <span className="capp-muted">Sua comissão: {percent(panel.me.rate_bps)} de cada venda feita{coordinator && panel.me.override_bps > 0 ? ` · ${percent(panel.me.override_bps)} sobre as vendas da equipe` : ""}.</span>
    </section>
    <FieldModuleNav /><FieldCommercialAlerts />
    <Link className="capp-button" href="/rua/nova"><FilePlus2 size={18} /> Nova ficha de cliente</Link>

    {coordinator && <section className="capp-section">
      <div className="capp-section-head"><h2><Users size={16} className="inline" /> Minha equipe</h2></div>
      {equipe && <p className={`capp-toast ${equipe === "ok" ? "" : "is-bad"}`} role="status">{Object.hasOwn(TEAM_MESSAGES, equipe) ? TEAM_MESSAGES[equipe] : TEAM_MESSAGES.erro}</p>}
      {panel.team.length === 0 ? <p className="capp-empty">Nenhum vendedor na sua equipe ainda. Adicione abaixo.</p>
        : <div className="capp-list">{panel.team.map((member) => <div key={member.id} className="capp-row">
          <span className="capp-row-main"><strong>{member.name}{member.active ? "" : " (desativado)"}</strong>
            <small>Este mês: {member.forms_month} ficha(s) · {member.sales_month} venda(s) · {formatCents(Number(member.sales_month_cents))}</small></span>
          <details>
            <summary className="capp-pill disclosure-button">{member.active ? "Desativar" : "Reativar"}</summary>
            <form action={coordinatorSaveSeller}>
              <input type="hidden" name="user_id" value={member.id} /><input type="hidden" name="full_name" value={member.name} /><input type="hidden" name="phone" value={member.phone ?? ""} />
              <input type="hidden" name="active" value={member.active ? "false" : "true"} />
              <button className="capp-button is-secondary" type="submit">Confirmar: {member.active ? "desativar" : "reativar"} {member.name.split(" ")[0]}</button>
            </form>
          </details>
        </div>)}</div>}
      <details className="capp-card">
        <summary className="capp-form-title disclosure-button"><UserPlus size={16} className="inline" /> Adicionar vendedor</summary>
        <form action={coordinatorSaveSeller} className="capp-form">
          <label htmlFor="s-name">Nome</label><input id="s-name" name="full_name" required minLength={3} maxLength={120} />
          <label htmlFor="s-email">E-mail (ele recebe o convite)</label><input id="s-email" name="email" type="email" required />
          <label htmlFor="s-phone">Celular</label><input id="s-phone" name="phone" type="tel" inputMode="tel" />
          <p className="capp-muted">Comissão do vendedor: {percent(panel.me.seller_rate_bps)} de cada venda (definida pela CredMaisPay).</p>
          <button className="capp-button" type="submit">Adicionar vendedor</button>
        </form>
      </details>
    </section>}

    <section className="capp-section">
      <div className="capp-section-head"><h2>Clientes em atraso{coordinator ? " da equipe" : ""}</h2></div>
      {panel.late.length === 0 ? <p className="capp-empty">Nenhum cliente em atraso.</p>
        : <div className="capp-list">{panel.late.map((late) => <div key={`${late.customer}-${late.store}`} className="capp-row">
          <span className="capp-row-main"><strong>{late.customer}</strong>
            <small>{late.store}{coordinator ? ` · ${late.agent}` : ""} · {late.count} parcela(s) · {formatCents(Number(late.amount_cents))}</small></span>
          <span className="capp-pill is-bad">{late.days} dia(s)</span>
          {late.phone && <a className="capp-link-button" href={`tel:${late.phone}`} aria-label={`Ligar para ${late.customer}`}><Phone size={18} /></a>}
        </div>)}</div>}
      <p className="capp-muted">A cobrança oficial é feita pela CredMaisPay. Se falar com o cliente, lembre do boleto no app dele.</p>
    </section>

    <section className="capp-section">
      <div className="capp-section-head"><h2>Fichas enviadas</h2></div>
      {panel.forms.length === 0 ? <p className="capp-empty">Nenhuma ficha ainda. Toque em “Nova ficha de cliente”.</p>
        : <div className="capp-list">{panel.forms.map((form) => {
          const current = stage(form);
          return <div key={form.id} className="capp-row">
            <span className="capp-row-main"><strong>{form.name}</strong>
              <small>{form.store} · {formatDateTime(form.created_at)}{coordinator ? ` · ${form.agent}` : ""}</small></span>
            <span className={`capp-pill ${current.tone}`}>{current.label}</span>
          </div>;
        })}</div>}
    </section>
  </>;
}
