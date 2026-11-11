import { SettingsForm, SettingsSubmitButton } from "@/components/operator/settings-form";
import { Save, Sparkles } from "lucide-react";
import { saveAutoApproval } from "@/app/actions/flow";
import { readPrivatePlatformSettings } from "@/lib/operator/private-settings";
import { formatCents } from "@/lib/ui/labels";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";

export default async function SettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const settings = await readPrivatePlatformSettings("approval");
  const params = await searchParams;
  const on = settings?.auto_approve_enabled ?? false;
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
    <section className={`detail-card gate-card${on ? "" : " is-off"}`} aria-labelledby="gate-title">
      <div className="gate-head"><h2 id="gate-title">Como uma ficha passa</h2><span className="gate-state">{on ? "Ligada" : "Desligada"}</span></div>
      <ol className="gate-flow">
        {[["Parecer da IA", "Recomenda aprovar"], ["Valor financiado", `Até ${formatCents(Number(settings?.auto_approve_max_cents ?? 50000))}`], ["Histórico do CPF", `${settings?.auto_approve_min_paid ?? 3} ou mais parcelas pagas, nenhuma com atraso`], ["Sinais de atenção", "Nenhuma restrição, renda, outras lojas ou idade"], ["Documentos", "Nenhum marcado com problema"]].map(([title, text], index) => <li key={title}><b>{index + 1}</b><strong>{title}</strong><small>{text}</small></li>)}
        <li className="is-result"><b aria-hidden="true">✓</b><strong>{on ? "Aprovada sem analista" : "Vai para a fila"}</strong><small>{on ? "Se uma regra falhar, a ficha segue para um analista." : "Desligada, toda ficha é decidida por um analista."}</small></li>
      </ol>
    </section>
    </div>
  </>;
}
