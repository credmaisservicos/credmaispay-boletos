import { SettingsForm, SettingsSubmitButton } from "@/components/operator/settings-form";
import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Save, SearchCheck } from "lucide-react";
import { saveBureauSettings } from "@/app/actions/bureau";
import { saveBureauBundles } from "@/app/actions/ux-wave";
import { bureauStorePrice, MAX_BUREAU_REUSE_DAYS } from "@/lib/bureau/items";
import { formatCents } from "@/lib/ui/labels";

/** Admin settings of the credit-bureau consultations (markup per item, store switch, default items for the analysis). */
export async function BureauSettingsSection({ client, saved, error }: { client: SupabaseClient; saved: boolean; error: boolean }) {
  const [{ data: settings, error: settingsError }, { data: items, error: itemsError }] = await Promise.all([
    client.from("platform_settings").select("bureau_markup_bps, bureau_store_enabled, bureau_default_items, bureau_reuse_days, bureau_quick_items, bureau_full_items").eq("singleton", true).maybeSingle(),
    client.from("bureau_items").select("code, name, price_cents, documents").eq("active", true).order("price_cents"),
  ]);
  if (settingsError || itemsError || !settings) throw new Error("Não foi possível carregar as configurações de consultas.");
  const markup = Number(settings?.bureau_markup_bps ?? 5000);
  const defaults: string[] = settings?.bureau_default_items ?? [];
  return <section className="detail-card" id="bureau">
    <div className="form-panel-heading"><span className="form-step"><SearchCheck size={15} /></span><div><h2>Consultas de crédito (bureau)</h2><p>Preço da loja = preço do provedor + margem, por item. Consultas da análise são pagas pela CredMaisPay, sem margem. <Link className="table-link action-control" href="/operador/consultas">Ver consultas e saldos</Link></p></div></div>
    {saved && <div className="info-banner" role="status">Configuração das consultas salva.</div>}
    {error && <div className="form-error" role="alert">Confira a margem (0% a 500%), o prazo (0 a {MAX_BUREAU_REUSE_DAYS} dias) e o limite de 15 itens por lista. Nos itens padrão da análise, escolha apenas opções de CPF do catálogo.</div>}
    <SettingsForm formKey="saveBureauSettings" action={saveBureauSettings} className="decision-form">
      <div className="form-field"><label htmlFor="bureau-markup">Margem sobre o preço do provedor (%)</label><div className="percent-input"><input id="bureau-markup" name="markup_percent" inputMode="decimal" pattern="\d{1,3}([.,]\d{1,2})?" defaultValue={(markup / 100).toFixed(2).replace(".", ",")} required aria-describedby="bureau-markup-help" /><span>%</span></div>
        <small className="form-microcopy" id="bureau-markup-help">Com a margem salva, um item de R$ 1,80 sai para a loja por {formatCents(bureauStorePrice(180, markup))}.</small></div>
      <div className="form-field"><label htmlFor="bureau-reuse">Reaproveitar resultado guardado por (dias)</label><input id="bureau-reuse" name="reuse_days" type="number" min={0} max={MAX_BUREAU_REUSE_DAYS} defaultValue={Number(settings?.bureau_reuse_days ?? 30)} aria-describedby="bureau-reuse-help" />
        <small className="form-microcopy" id="bureau-reuse-help">Se o mesmo CPF ou CNPJ for consultado de novo nesse prazo (por qualquer loja ou na análise), o resultado guardado aparece com a data dele e não há nova busca nos birôs. 0 = sempre consulta nova.</small></div>
      <label className="cancel-confirm"><input type="checkbox" name="store_enabled" defaultChecked={settings?.bureau_store_enabled !== false} /> Ferramenta de consultas ativa para as lojas</label>
      <fieldset className="grid gap-1" aria-describedby="bureau-default-help"><legend className="text-[13px] font-bold">Itens marcados por padrão na análise</legend>
        <p id="bureau-default-help" className="form-microcopy">Escolha até 15 itens. Salve esta configuração antes de editar os pacotes abaixo.</p>
        {!(items ?? []).some((item) => (item.documents as string[]).includes("cpf")) && <p className="status-explainer">Não há itens de CPF ativos no catálogo. Nenhum item será marcado por padrão.</p>}
        {(items ?? []).filter((item) => (item.documents as string[]).includes("cpf")).map((item) => <label key={item.code} className="cancel-confirm">
          <input type="checkbox" name="items" value={item.code} defaultChecked={defaults.includes(item.code)} /> {item.name} <small className="text-muted">{formatCents(Number(item.price_cents))}</small>
        </label>)}
      </fieldset>
      <div><SettingsSubmitButton className="button-primary"><Save size={14} /> Salvar consultas</SettingsSubmitButton></div>
    </SettingsForm>
    <SettingsForm formKey="saveBureauBundles" action={saveBureauBundles} className="decision-form mt-4 border-t border-line pt-4">
      <p className="text-[13px] font-bold">Pacotes prontos para as lojas</p>
      <p className="form-microcopy" id="bureau-bundles-help">Escolha até 15 itens por pacote. A loja confere o total antes de consultar. Itens que não valem para o documento (CPF ou CNPJ) ficam de fora. Os pacotes são salvos separadamente da configuração acima.</p>
      {!(items ?? []).length && <p className="status-explainer">Nenhum item ativo disponível. Confira o catálogo em <Link className="table-link" href="/operador/consultas">Consultas e saldos</Link>.</p>}
      {([["quick", "Análise rápida", (settings?.bureau_quick_items ?? []) as string[]], ["full", "Completa", (settings?.bureau_full_items ?? []) as string[]]] as const).map(([name, label, chosen]) => <fieldset key={name} className="grid gap-1" aria-describedby="bureau-bundles-help"><legend className="text-[13px] font-bold">{label}</legend>
        {(items ?? []).map((item) => <label key={item.code} className="cancel-confirm">
          <input type="checkbox" name={name} value={item.code} defaultChecked={chosen.includes(item.code)} /> {item.name} <small className="text-muted">{formatCents(bureauStorePrice(Number(item.price_cents), markup))} para a loja</small>
        </label>)}
      </fieldset>)}
      <div><SettingsSubmitButton className="button-secondary"><Save size={14} /> Salvar pacotes</SettingsSubmitButton></div>
    </SettingsForm>
  </section>;
}
