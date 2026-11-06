import { SettingsForm, SettingsSubmitButton } from "@/components/operator/settings-form";
import { Save, Sparkles } from "lucide-react";
import { saveAutoApproval } from "@/app/actions/flow";
import { requireOperatorPermission } from "@/lib/operator/context";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";

export default async function SettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const { data: settings, error: loadError } = await client.from("platform_settings").select("auto_approve_enabled, auto_approve_max_cents, auto_approve_min_paid").eq("singleton", true).maybeSingle();
  if (loadError || !settings) throw new Error("Não foi possível carregar as configurações.");
  const params = await searchParams;
  return <>
    <SettingsPageHeading section="aprovacao-automatica" />
    {params.automatica && <div className="info-banner" role="status">Aprovação automática salva.</div>}
    {params.erro === "automatica" && <div className="form-error" role="alert">Use um valor de R$ 0,00 a R$ 100.000,00 e de 1 a 100 parcelas pagas.</div>}
    <div className="settings-section-body">
<section className="detail-card" id="automatica">
      <div className="form-panel-heading"><span className="form-step"><Sparkles size={15} /></span><div><h2>Aprovação automática (IA)</h2><p>A IA dá um parecer em cada ficha nova. Com a opção ligada, a ficha é aprovada sem analista só quando a IA recomenda aprovar e todas as regras abaixo passam. Recusas e pedidos de documentos são sempre de uma pessoa.</p></div></div>
      <SettingsForm formKey="saveAutoApproval" action={saveAutoApproval} className="decision-form">
        <label className="cancel-confirm"><input type="checkbox" name="auto_enabled" defaultChecked={settings?.auto_approve_enabled ?? false} /> Aprovar automaticamente os casos fáceis</label>
        <div className="form-field"><label htmlFor="auto-max">Valor financiado máximo (R$, sem a entrada)</label><input id="auto-max" name="auto_max_reais" inputMode="decimal" placeholder="ex.: 500,00" defaultValue={(Number(settings?.auto_approve_max_cents ?? 50000) / 100).toFixed(2).replace(".", ",")} required /></div>
        <div className="form-field"><label htmlFor="auto-paid">Parcelas já pagas pelo CPF, no mínimo</label><input id="auto-paid" name="auto_min_paid" type="number" min={1} max={100} step={1} defaultValue={settings?.auto_approve_min_paid ?? 3} required aria-describedby="auto-paid-help" /></div>
        <small className="form-microcopy" id="auto-paid-help">Também precisa: nenhuma parcela paga com atraso, vencida, em acordo ou baixada; nenhum sinal de atenção (restrição, renda comprometida acima de 30%, outras lojas, menor de idade); nenhum documento marcado com problema.</small>
        <div><SettingsSubmitButton className="button-primary"><Save size={14} /> Salvar aprovação automática</SettingsSubmitButton></div>
      </SettingsForm>
    </section>
    </div>
  </>;
}
