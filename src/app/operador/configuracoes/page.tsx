import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { requireOperatorPermission } from "@/lib/operator/context";
import { formatCents } from "@/lib/ui/labels";
import { SETTINGS_GROUPS, SETTINGS_SECTIONS, legacySettingsSection, settingsHref } from "./sections";

export default async function OperatorSettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client } = await requireOperatorPermission("admin");
  const params = await searchParams;
  // Old action redirects and saved links still open the corresponding section.
  const key = typeof params.erro === "string" ? params.erro : Object.keys(params).find((key) => legacySettingsSection(key));
  const section = key ? legacySettingsSection(key) : undefined;
  if (section) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (typeof value === "string") query.set(key, value);
    redirect(`${settingsHref(section.slug)}?${query}`);
  }

  const { data: settings } = await client.from("platform_settings").select("default_addon_rate_bps, max_installments, approval_valid_days, commission_rate_bps, monthly_fee_cents, late_fee_bps, hours_start, hours_end, require_operator_mfa, notice_text").eq("singleton", true).maybeSingle();
  const percent = (bps?: number | null) => bps == null ? "—" : `${(bps / 100).toFixed(2).replace(".", ",")}%`;
  const facts: { slug: Parameters<typeof settingsHref>[0]; label: string; value: string }[] = [
    { slug: "taxas", label: "Taxa mensal", value: percent(settings?.default_addon_rate_bps) },
    { slug: "parcelamento", label: "Parcelas no máximo", value: settings?.max_installments ? `${settings.max_installments}x` : "—" },
    { slug: "validade", label: "Validade da aprovação", value: settings?.approval_valid_days ? `${settings.approval_valid_days} dias` : "—" },
    { slug: "tarifas", label: "Comissão", value: percent(settings?.commission_rate_bps) },
    { slug: "tarifas", label: "Mensalidade", value: settings?.monthly_fee_cents == null ? "—" : formatCents(settings.monthly_fee_cents) },
    { slug: "cobranca", label: "Multa por atraso", value: percent(settings?.late_fee_bps) },
    { slug: "atendimento", label: "Atendimento", value: settings ? `${settings.hours_start}h às ${settings.hours_end}h` : "—" },
    { slug: "atendimento", label: "2FA da equipe", value: settings ? settings.require_operator_mfa ? "Obrigatória" : "Opcional" : "—" },
    { slug: "avisos", label: "Aviso nos painéis", value: settings?.notice_text ? "No ar" : "Nenhum" },
  ];
  return <>
    <div className="page-heading settings-page-heading"><div>
      <p className="eyebrow">Sistema</p>
      <h1>Configurações</h1>
      <p>Tudo no seu lugar. Escolha uma seção para consultar ou ajustar as regras da plataforma.</p>
    </div></div>
    <section aria-labelledby="settings-facts-title"><h2 id="settings-facts-title" className="section-title">Regras em uso</h2>
      <ul className="settings-facts">{facts.map((fact) => <li key={fact.label}><Link href={settingsHref(fact.slug)}><small>{fact.label}</small><strong>{fact.value}</strong></Link></li>)}</ul>
    </section>
    {SETTINGS_GROUPS.map((group) => <section className="settings-overview-group" key={group} aria-labelledby={`settings-group-${group}`}>
      <h2 id={`settings-group-${group}`}>{group} <span className="chip-count">{SETTINGS_SECTIONS.filter((section) => section.group === group).length}</span></h2>
      <div className="settings-overview-grid">
        {SETTINGS_SECTIONS.filter((section) => section.group === group).map((section) => <Link className="settings-overview-card" key={section.slug} href={settingsHref(section.slug)}>
          <div><strong>{section.label}</strong><p>{section.description}</p></div>
          <ChevronRight size={18} aria-hidden="true" />
        </Link>)}
      </div>
    </section>)}
  </>;
}
