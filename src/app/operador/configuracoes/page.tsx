import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRight, History } from "lucide-react";
import { requireOperatorPermission } from "@/lib/operator/context";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import { SETTING_LABELS, settingValue, settingsDifferences } from "@/lib/operator/setting-labels";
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

  const [{ data: settings }, { data: changes }, { data: team }] = await Promise.all([
    client.from("platform_settings").select("default_addon_rate_bps, max_installments, approval_valid_days, commission_rate_bps, monthly_fee_cents, late_fee_bps, hours_start, hours_end, require_operator_mfa, notice_text").eq("singleton", true).maybeSingle(),
    client.from("security_events").select("id, actor_id, details, created_at").eq("event_type", "settings.changed").order("created_at", { ascending: false }).limit(30),
    client.rpc("operator_team"),
  ]);
  const emailById = new Map(((team ?? []) as { user_id: string; email: string }[]).map((row) => [row.user_id, row.email]));
  const recent = (changes ?? []).map((change) => ({ ...change, differences: settingsDifferences(change.details) })).filter((change) => change.differences.length > 0).slice(0, 5);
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
      <h1>Configurações</h1>
      <p>Tudo no seu lugar. Escolha uma seção no menu, ou busque pelo nome, para ver o valor atual, a prévia do efeito e quem mudou por último.</p>
    </div></div>
    <section aria-labelledby="settings-facts-title"><h2 id="settings-facts-title" className="section-title">Regras em uso</h2>
      <ul className="settings-facts">{facts.map((fact) => <li key={fact.label}><Link href={settingsHref(fact.slug)}><small>{fact.label}</small><strong>{fact.value}</strong></Link></li>)}</ul>
    </section>
    <section className="detail-card settings-recent" aria-labelledby="settings-recent-title">
      <div className="settings-recent-head"><h2 id="settings-recent-title"><History size={15} aria-hidden="true" /> Mudanças recentes</h2><Link className="table-link" href={settingsHref("historico")}>Ver tudo e desfazer</Link></div>
      {recent.length === 0 ? <p className="status-explainer">Nenhuma mudança registrada ainda. Quando alguém salvar uma configuração, ela aparece aqui com quem mudou e o valor anterior.</p>
        : <ol className="timeline">{recent.map((change) => <li key={change.id}>
          <strong>{change.actor_id ? emailById.get(change.actor_id) ?? `Usuário …${String(change.actor_id).slice(-6)}` : "Sistema"}</strong>
          {change.differences.map(([key, value]) => <span key={key}>{SETTING_LABELS[key] ?? key}: {settingValue(key, value.de)} → {settingValue(key, value.para)}</span>)}
          <small>{formatDateTime(change.created_at)}</small>
        </li>)}</ol>}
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
