import Link from "next/link";
import { redirect } from "next/navigation";
import { saveFieldCommissionPolicy } from "@/app/actions/field";
import { SettingsForm } from "@/components/operator/settings-form";
import { ErrorNote } from "@/components/ui";
import { requireOperatorPermission } from "@/lib/operator/context";
import { ImpactSubmit } from "../settings-actions";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";

export default async function FieldCommissionSettings({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client, membership } = await requireOperatorPermission("admin");
  if (membership.operator_role !== "admin") redirect("/acesso-negado");
  const [{ data, error }, params] = await Promise.all([client.rpc("get_field_commission_policy"), searchParams]);
  return <>
    <SettingsPageHeading section="comissoes-rua" />
    {params.salvo && <p className="info-banner" role="status">Regra de comissões salva.</p>}
    {params.erro && <p className="form-error" role="alert">Não foi possível salvar. Confira as opções e tente de novo.</p>}
    {!data || error ? <ErrorNote retry>Não foi possível carregar a regra de comissões.</ErrorNote> :
      <section className="detail-card">
        <SettingsForm formKey="fieldCommissionPolicy" action={saveFieldCommissionPolicy} className="decision-form">
          <label className="form-field">Quando começa a contar o prazo<select name="release_event" defaultValue={data.release_event} required>
            <option value="accepted">Após o aceite do contrato</option>
            <option value="entry_paid">Após o aceite e o pagamento da entrada, se houver</option>
            <option value="first_installment">Após o aceite e o pagamento da primeira parcela</option>
          </select></label>
          <label className="form-field">Prazo para liberar a comissão<select name="delay_days" defaultValue={String(data.delay_days)} required>
            <option value="0">Na hora</option>
            <option value="7">7 dias</option>
            <option value="15">15 dias</option>
            <option value="30">30 dias</option>
          </select></label>
          <label className="form-field">Venda cancelada com comissão já paga<select name="cancellation" defaultValue={data.cancellation} required>
            <option value="review">Enviar para minha revisão</option>
            <option value="retain">Manter a comissão paga</option>
            <option value="recovery_due">Registrar devolução pendente</option>
          </select></label>
          <p className="form-microcopy">A liberação indica quando o financeiro pode registrar um pagamento. A devolução é acompanhada no painel da equipe de rua.</p>
          <ImpactSubmit className="button-primary" impact="A regra recalcula quando as comissões em aberto ficam disponíveis. Os pagamentos registrados permanecem no extrato."
            fields={{ release_event: "Início do prazo", delay_days: "Prazo", cancellation: "Venda cancelada" }}>Salvar regra de comissões</ImpactSubmit>
        </SettingsForm>
      </section>}
    <Link href="/operador/rua?revisao=1#rt-paid" className="ob-btn">Conferir comissões de vendas canceladas</Link>
  </>;
}
