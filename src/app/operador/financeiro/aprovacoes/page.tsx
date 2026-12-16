import Link from "next/link";
import { z } from "zod";
import { writeOffInstallment } from "@/app/actions/compliance";
import { markStoreFeePaid } from "@/app/actions/fees";
import { approveManualPayment } from "@/app/actions/payments";
import { approveFinancialSetting } from "@/app/actions/settings-revert";
import { AdminAlert, AdminBadge, AdminEmpty, AdminHeading, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { requireOperatorPermission } from "@/lib/operator/context";
import { SETTING_LABELS, settingValue } from "@/lib/operator/setting-labels";
import { formatCents, formatDateTime, formatDay } from "@/lib/ui/labels";
import "./operator-financial-approvals.css";

const request = z.object({ id: z.uuid(), object_id: z.uuid(), store_id: z.uuid(), store_name: z.string(), amount_cents: z.number().int(), requested_at: z.string(), requested_by_me: z.boolean() });
const requests = z.array(z.discriminatedUnion("action", [
  request.extend({ action: z.literal("installment_loss"), review_details: z.object({ reason: z.string(), due_on: z.iso.date(), application_id: z.uuid(), installment_number: z.number().int() }) }),
  request.extend({ action: z.literal("store_fee_manual"), review_details: z.object({ paid_on: z.iso.date(), note: z.string().nullable(), reference_month: z.iso.date().nullable(), kind: z.enum(["monthly", "setup"]) }) }),
  request.extend({ action: z.literal("manual_payment"), review_details: z.object({ kind: z.enum(["installment", "entry", "agreement_installment"]), application_id: z.uuid(), paid_on: z.iso.date(), note: z.string().nullable(), approved: z.boolean(), installment_number: z.number().int().nullable() }) }),
]));
const manualPaymentLabels = { installment: "Baixa manual de parcela", entry: "Baixa manual de entrada", agreement_installment: "Baixa manual de parcela do acordo" } as const;
const settingsLabels = { "setting:rates": "Taxas de parcela", "setting:tariffs": "Tarifas da plataforma", "setting:collection": "Multa e juros", "setting:unit_tariffs": "Tarifas da unidade", "setting:discount": "Teto de desconto em acordos", "setting:automatic": "Aprovação automática", "setting:revert": "Restauração de configuração" } as const;
const settingsRequests = z.array(z.object({ id: z.uuid(), action: z.custom<keyof typeof settingsLabels>((value) => typeof value === "string" && Object.hasOwn(settingsLabels, value)), store_name: z.string().nullable(), requested_at: z.string(), requested_by_me: z.boolean(), review_details: z.object({ before: z.record(z.string(), z.unknown()), after: z.record(z.string(), z.unknown()), effective_on: z.iso.date().optional() }) }));

export default async function LedgerApprovals({ searchParams }: { searchParams: Promise<{ pagina?: string; pagina_config?: string; resultado?: string; erro?: string }> }) {
  const { client, membership } = await requireOperatorPermission("finance");
  const admin = membership.operator_role === "admin";
  const params = await searchParams;
  const page = Math.min(100_000, Math.max(0, Math.floor(Number(params.pagina) || 1) - 1));
  const settingsPage = Math.min(100_000, Math.max(0, Math.floor(Number(params.pagina_config) || 1) - 1));
  const [{ data, error }, settingResult] = await Promise.all([client.rpc("pending_ledger_approvals", { p_page: page }), admin ? client.rpc("pending_financial_setting_approvals", { p_page: settingsPage }) : null]);
  const parsed = requests.safeParse(data);
  const rows = parsed.success ? parsed.data : [];
  const settings = settingsRequests.safeParse(settingResult?.data ?? (admin ? null : []));
  const href = (index: number) => `/operador/financeiro/aprovacoes?pagina=${index + 1}&pagina_config=${settingsPage + 1}`;
  const settingsHref = (index: number) => `/operador/financeiro/aprovacoes?pagina=${page + 1}&pagina_config=${index + 1}#configuracoes-pendentes`;
  const errorText = params.erro === "own_request" ? "Outro operador precisa confirmar esta solicitação." : params.erro === "changed" ? "Os dados da operação mudaram. Confira o registro original antes de solicitar novo aval." : "Não foi possível confirmar. Confira se a operação ainda está disponível.";
  return <AdminScreen>
    <AdminHeading title="Aprovações financeiras" description="Confira os dados e registre o segundo aval. Quem solicitou não pode aprovar a própria operação." actions={<Link className="a2-button" href="/operador/financeiro/contas-pix">Trocas de conta Pix</Link>} />
    {params.resultado === "solicitada" && <AdminAlert>Solicitação registrada. Outro responsável autorizado precisa confirmar.</AdminAlert>}
    {params.resultado === "aplicada" && <AdminAlert tone="success">Segunda aprovação registrada. A operação foi aplicada.</AdminAlert>}
    {params.erro && <AdminAlert tone="danger">{errorText}</AdminAlert>}
    {error || !parsed.success ? <AdminAlert tone="danger">Não foi possível consultar as aprovações.</AdminAlert> : <AdminPanel title="Lançamentos para confirmar" description="Baixas manuais, perdas e pagamentos registrados fora da plataforma.">
      {rows.length === 0 && <AdminEmpty title="Nenhuma solicitação nesta página" description="As próximas solicitações pendentes aparecerão aqui." />}
      <ul className="a2-approval-list">{rows.slice(0, 40).map((row) => {
        const title = row.action === "installment_loss" ? "Baixa por perda" : row.action === "manual_payment" ? manualPaymentLabels[row.review_details.kind] : row.review_details.kind === "setup" ? "Adesão paga manualmente" : "Mensalidade paga manualmente";
        return <li key={row.id}><article className="a2-approval-card"><header><div><h3>{title}</h3><p><Link href={`/operador/lojas/${row.store_id}`}>{row.store_name}</Link> · solicitada {formatDateTime(row.requested_at)}</p></div><strong>{formatCents(row.amount_cents)}</strong></header>
          {row.action === "installment_loss" ? <p>Parcela {row.review_details.installment_number}, vencida em {formatDay(row.review_details.due_on)}. Motivo: {row.review_details.reason}. <Link href={`/operador/solicitacoes/${row.review_details.application_id}#venda`}>Ver solicitação</Link></p>
            : row.action === "manual_payment" ? <p>{row.review_details.installment_number !== null && `Parcela ${row.review_details.installment_number}. `}Recebida em {formatDay(row.review_details.paid_on)}. {row.review_details.note && `Observação: ${row.review_details.note}. `}<Link href={`/operador/solicitacoes/${row.review_details.application_id}#venda`}>Ver solicitação</Link></p>
              : <p>Recebida em {formatDay(row.review_details.paid_on)}. {row.review_details.reference_month && `Referência ${formatDay(row.review_details.reference_month)}. `}{row.review_details.note && `Observação: ${row.review_details.note}`}</p>}
          {row.requested_by_me ? <AdminBadge tone="warning">Aguarda outro operador</AdminBadge> : <form action={row.action === "manual_payment" ? approveManualPayment : row.action === "installment_loss" ? writeOffInstallment : markStoreFeePaid}>
            <input type="hidden" name="approval_id" value={row.id} />
            {row.action === "installment_loss" ? <><input type="hidden" name="installment_id" value={row.object_id} /><input type="hidden" name="reason" value={row.review_details.reason} /></> : row.action === "store_fee_manual" && <><input type="hidden" name="fee_id" value={row.object_id} /><input type="hidden" name="paid_on" value={row.review_details.paid_on} /><input type="hidden" name="note" value={row.review_details.note ?? ""} /></>}
            <AdminSubmit className="is-primary" pendingLabel="Confirmando…">{row.action === "manual_payment" && row.review_details.approved ? "Retomar baixa" : "Confirmar lançamento"}</AdminSubmit>
          </form>}
        </article></li>;
      })}</ul>
      {(page > 0 || rows.length > 40) && <nav className="a2-approval-pagination" aria-label="Páginas de aprovações">{page > 0 && <Link className="a2-button" href={href(page - 1)}>Anterior</Link>}<span>Página {page + 1}</span>{rows.length > 40 && <Link className="a2-button" href={href(page + 1)}>Próxima</Link>}</nav>}
    </AdminPanel>}
    {admin && <div id="configuracoes-pendentes"><AdminPanel title="Configurações para confirmar" description="Compare os valores antes e depois; alterações de configuração também exigem um segundo administrador.">
      {settingResult?.error || !settings.success ? <AdminAlert tone="danger">Não foi possível consultar as mudanças de configuração.</AdminAlert> : settings.data.length === 0 ? <AdminEmpty title="Nenhuma mudança nesta página" /> : <ul className="a2-approval-list">{settings.data.slice(0, 40).map((row) => <li key={row.id}><article className="a2-approval-card">
        <header><div><h3>{settingsLabels[row.action]}</h3><p>{row.store_name ?? "Plataforma"} · solicitada {formatDateTime(row.requested_at)}</p></div></header>
        {row.review_details.effective_on && <p>Vigência prevista: {formatDay(row.review_details.effective_on)}.</p>}
        <dl className="a2-approval-diff">{Object.entries(row.review_details.after).flatMap(([key, next]) => { const before = settingValue(key, row.review_details.before[key]); const after = settingValue(key, next); return before === after ? [] : [<div key={key}><dt>{SETTING_LABELS[key] ?? key}</dt><dd>{before}<span aria-hidden="true"> → </span>{after}</dd></div>]; })}</dl>
        {row.requested_by_me ? <AdminBadge tone="warning">Aguarda outro administrador</AdminBadge> : <form action={approveFinancialSetting}><input type="hidden" name="approval_id" value={row.id} /><AdminSubmit className="is-primary" pendingLabel="Confirmando…">Confirmar mudança</AdminSubmit></form>}
      </article></li>)}</ul>}
      {settings.success && (settingsPage > 0 || settings.data.length > 40) && <nav className="a2-approval-pagination" aria-label="Páginas de configurações pendentes">{settingsPage > 0 && <Link className="a2-button" href={settingsHref(settingsPage - 1)}>Anterior</Link>}<span>Página {settingsPage + 1}</span>{settings.data.length > 40 && <Link className="a2-button" href={settingsHref(settingsPage + 1)}>Próxima</Link>}</nav>}
    </AdminPanel></div>}
  </AdminScreen>;
}
