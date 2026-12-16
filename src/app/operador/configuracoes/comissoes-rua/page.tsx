import Link from "next/link";
import { redirect } from "next/navigation";
import { saveFieldCommissionPolicy } from "@/app/actions/field";
import { AdminAlert, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminImpactSubmit, AdminSettingsForm } from "@/components/operator/admin-settings";
import { AdminSettingsHeading } from "@/components/operator/admin-settings-history";
import { requireOperatorPermission } from "@/lib/operator/context";
import type { SettingsSearchParams } from "../settings-page-heading";

export default async function FieldCommissionSettings({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client, membership } = await requireOperatorPermission("admin");
  if (membership.operator_role !== "admin") redirect("/acesso-negado");
  const [{ data, error }, params] = await Promise.all([client.rpc("get_field_commission_policy"), searchParams]);
  return <AdminScreen width="readable">
    <AdminSettingsHeading section="comissoes-rua" />
    {params.salvo && <AdminAlert tone="success">Regra de comissões salva.</AdminAlert>}
    {params.erro && <AdminAlert tone="danger">Não foi possível salvar. Confira as opções e tente novamente.</AdminAlert>}
    {!data || error ? <AdminAlert tone="danger">Não foi possível carregar a regra de comissões.</AdminAlert> : <AdminPanel title="Liberação de comissão" description="A regra define quando o financeiro pode registrar o pagamento. Pagamentos já feitos permanecem no extrato.">
      <AdminSettingsForm formKey="field-commission-policy" action={saveFieldCommissionPolicy} className="a2-form">
        <label className="a2-field">Quando começa o prazo<select name="release_event" defaultValue={data.release_event} required><option value="accepted">Após aceite do contrato</option><option value="entry_paid">Após aceite e pagamento da entrada, se houver</option><option value="first_installment">Após aceite e pagamento da primeira parcela</option></select></label>
        <label className="a2-field">Prazo para liberar<select name="delay_days" defaultValue={String(data.delay_days)} required><option value="0">Imediatamente</option><option value="7">7 dias</option><option value="15">15 dias</option><option value="30">30 dias</option></select></label>
        <label className="a2-field">Se a venda for cancelada após pagar a comissão<select name="cancellation" defaultValue={data.cancellation} required><option value="review">Enviar para revisão</option><option value="retain">Manter comissão paga</option><option value="recovery_due">Registrar devolução pendente</option></select></label>
        <div className="a2-settings-impact"><strong>Após a mudança</strong><span>Comissões em aberto seguem a regra nova. Valores já registrados permanecem no extrato; devoluções são acompanhadas no painel da equipe de rua.</span></div>
        <AdminImpactSubmit fields={{ release_event: "Início do prazo", delay_days: "Prazo", cancellation: "Venda cancelada" }} impact="A regra recalcula quando as comissões em aberto ficam disponíveis. Pagamentos registrados permanecem no extrato.">Salvar regra</AdminImpactSubmit>
      </AdminSettingsForm>
    </AdminPanel>}
    <AdminPanel title="Comissões de vendas canceladas"><div className="a2-link-list"><Link href="/operador/rua?revisao=1#rt-paid">Conferir comissões e devoluções</Link></div></AdminPanel>
  </AdminScreen>;
}
