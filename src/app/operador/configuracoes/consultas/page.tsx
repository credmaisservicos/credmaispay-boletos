import Link from "next/link";
import { Save, SearchCheck } from "lucide-react";
import { saveBureauSettings } from "@/app/actions/bureau";
import { saveBureauBundles } from "@/app/actions/ux-wave";
import { AdminAlert, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { AdminSettingsForm } from "@/components/operator/admin-settings";
import { AdminSettingsHeading } from "@/components/operator/admin-settings-history";
import { requireOperatorPermission } from "@/lib/operator/context";
import { bureauStorePrice, MAX_BUREAU_REUSE_DAYS } from "@/lib/bureau/items";
import { formatCents } from "@/lib/ui/labels";
import type { SettingsSearchParams } from "../settings-page-heading";

export default async function BureauSettingsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const [{ data: settings, error: settingsError }, { data: items, error: itemsError }, params] = await Promise.all([
    client.from("platform_settings").select("bureau_markup_bps, bureau_store_enabled, bureau_default_items, bureau_reuse_days, bureau_quick_items, bureau_full_items").eq("singleton", true).maybeSingle(),
    client.from("bureau_items").select("code, name, price_cents, documents").eq("active", true).order("price_cents"),
    searchParams,
  ]);
  const markup = Number(settings?.bureau_markup_bps ?? 5000);
  const defaults: string[] = (settings?.bureau_default_items as string[] | null) ?? [];

  return <AdminScreen>
    <AdminSettingsHeading section="consultas" />
    {params.bureau && <AdminAlert tone="success">Configuração das consultas salva.</AdminAlert>}
    {params.erro === "bureau" && <AdminAlert tone="danger">Confira a margem, o prazo de reaproveitamento e os limites dos itens selecionados.</AdminAlert>}
    {settingsError || itemsError || !settings ? <AdminAlert tone="danger">Não foi possível carregar as configurações do bureau.</AdminAlert> : <>
      <AdminPanel title="Preço e disponibilidade" description="O preço da loja soma a margem ao preço do provedor. Consultas iniciadas na análise são pagas pela CredMaisPay sem margem." actions={<Link className="a2-button is-secondary" href="/operador/consultas">Ver consultas e saldos</Link>}>
        <AdminSettingsForm action={saveBureauSettings} className="a2-bureau-form" formKey="bureau-settings">
          <label className="a2-field">Margem sobre o preço do provedor (%)<input name="markup_percent" inputMode="decimal" pattern="\d{1,3}([.,]\d{1,2})?" defaultValue={(markup / 100).toFixed(2).replace(".", ",")} required /><small>Um item de R$ 1,80 custa {formatCents(bureauStorePrice(180, markup))} para a loja.</small></label>
          <label className="a2-field">Reaproveitar resultado por (dias)<input name="reuse_days" type="number" min={0} max={MAX_BUREAU_REUSE_DAYS} defaultValue={Number(settings.bureau_reuse_days ?? 30)} /><small>O resultado existente é usado para o mesmo CPF ou CNPJ, em qualquer loja ou análise. Zero sempre faz uma nova consulta.</small></label>
          <label className="a2-bureau-switch"><input type="checkbox" name="store_enabled" defaultChecked={settings.bureau_store_enabled !== false} /> Disponibilizar consultas para as lojas</label>
          <fieldset className="a2-bureau-checks"><legend>Itens marcados por padrão na análise</legend><p className="a2-helptext">Escolha até 15 itens de CPF. Salve antes de editar os pacotes abaixo.</p>
            {!(items ?? []).some((item) => (item.documents as string[]).includes("cpf")) && <p className="a2-helptext">Não há itens de CPF ativos no catálogo.</p>}
            {(items ?? []).filter((item) => (item.documents as string[]).includes("cpf")).map((item) => <label key={item.code}><input type="checkbox" name="items" value={item.code} defaultChecked={defaults.includes(item.code)} /> <span>{item.name}</span><small>{formatCents(Number(item.price_cents))}</small></label>)}
          </fieldset>
          <AdminSubmit><Save size={14} aria-hidden="true" /> Salvar configuração</AdminSubmit>
        </AdminSettingsForm>
      </AdminPanel>

      <AdminPanel title="Pacotes prontos para as lojas" description="Cada loja confere o total antes de consultar. O preço é ajustado pela margem acima; pacotes podem misturar itens de CPF e CNPJ.">
        {!(items ?? []).length && <AdminAlert tone="warning">Nenhum item ativo. Confira o <Link href="/operador/consultas">catálogo de consultas</Link>.</AdminAlert>}
        <AdminSettingsForm action={saveBureauBundles} className="a2-bureau-form" formKey="bureau-bundles">
          {([ ["quick", "Análise rápida", (settings.bureau_quick_items as string[] | null) ?? []], ["full", "Completa", (settings.bureau_full_items as string[] | null) ?? []] ] as const).map(([name, title, chosen]) => <fieldset key={name} className="a2-bureau-checks"><legend>{title}</legend>
            {(items ?? []).map((item) => <label key={item.code}><input type="checkbox" name={name} value={item.code} defaultChecked={chosen.includes(item.code)} /> <span>{item.name}</span><small>{formatCents(bureauStorePrice(Number(item.price_cents), markup))} para a loja</small></label>)}
          </fieldset>)}
          <AdminSubmit className="is-secondary"><SearchCheck size={14} aria-hidden="true" /> Salvar pacotes</AdminSubmit>
        </AdminSettingsForm>
      </AdminPanel>
    </>}
  </AdminScreen>;
}
