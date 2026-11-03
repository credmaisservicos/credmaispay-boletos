import Link from "next/link";
import { FilePlus2, Phone, Users } from "lucide-react";
import { requireRole } from "@/lib/auth/access";
import { APPLICATION_STATUS_LABELS, formatCents, formatDateTime } from "@/lib/ui/labels";

type Form = { id: string; created_at: string; name: string; store: string; agent: string; amount_cents: number | null; pre_status: string; application_status: string | null; sale_cents: number | null; sale_status: string | null };
type Member = { id: string; name: string; active: boolean; rate_bps: number; forms_month: number; sales_month: number; sales_month_cents: number };
type Late = { customer: string; phone: string; store: string; agent: string; days: number; count: number; amount_cents: number };
type Panel = {
  me: { name: string; kind: "coordinator" | "seller"; rate_bps: number; override_bps: number };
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
export default async function FieldHome() {
  const { client } = await requireRole(["field_agent"]);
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
    <Link className="capp-button" href="/rua/nova"><FilePlus2 size={18} /> Nova ficha de cliente</Link>

    {coordinator && <section className="capp-section">
      <div className="capp-section-head"><h2><Users size={16} className="inline" /> Minha equipe</h2></div>
      {panel.team.length === 0 ? <p className="capp-empty">Nenhum vendedor na sua equipe ainda. Peça à CredMaisPay para cadastrar.</p>
        : <div className="capp-list">{panel.team.map((member) => <div key={member.id} className="capp-row">
          <span className="capp-row-main"><strong>{member.name}{member.active ? "" : " (inativo)"}</strong>
            <small>Este mês: {member.forms_month} ficha(s) · {member.sales_month} venda(s) · {formatCents(Number(member.sales_month_cents))}</small></span>
        </div>)}</div>}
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
