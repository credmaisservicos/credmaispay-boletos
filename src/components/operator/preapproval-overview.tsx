import type { SupabaseClient } from "@supabase/supabase-js";
import { BadgeCheck, CalendarClock, Sparkles, Wallet } from "lucide-react";
import { DonutChart } from "@/components/charts";
import { MonthBars } from "@/components/month-bars";
import { Metric } from "@/components/ui";
import { formatCents } from "@/lib/ui/labels";
import { lastMonths, monthOf } from "./month-keys";

const clock = () => Date.now();

/** Pre-approved credit offers: active, total offered, expiring in 7 days, granted in 30 days, by situation and month. */
export async function PreapprovalOverview({ client, today }: { client: SupabaseClient; today: string }) {
  const { data } = await client.from("cpf_preapprovals").select("amount_cents, valid_until, revoked_at, created_at").limit(10000);
  const rows = (data ?? []) as { amount_cents: number; valid_until: string; revoked_at: string | null; created_at: string }[];
  const now = clock(), week = new Date(now + 7 * 86_400_000).toISOString().slice(0, 10);
  const active = rows.filter((row) => !row.revoked_at && row.valid_until >= today);
  const expired = rows.filter((row) => !row.revoked_at && row.valid_until < today).length, revoked = rows.filter((row) => row.revoked_at).length;
  const months = lastMonths(6, now).map((month) => ({ ...month, value: rows.filter((row) => monthOf(row.created_at) === month.key).length }));
  return <>
    <div className="metric-grid">
      <Metric label="Ofertas ativas" value={active.length} note="Válidas hoje" icon={<BadgeCheck size={16} aria-hidden="true" />} />
      <Metric label="Crédito oferecido" value={formatCents(active.reduce((sum, row) => sum + Number(row.amount_cents), 0))} note="Soma das ofertas ativas" icon={<Wallet size={16} aria-hidden="true" />} />
      <Metric label="Vencem em 7 dias" value={active.filter((row) => row.valid_until <= week).length} note="Renove ou deixe vencer" icon={<CalendarClock size={16} aria-hidden="true" />} />
      <Metric label="Concedidas em 30 dias" value={rows.filter((row) => now - Date.parse(row.created_at) < 30 * 86_400_000).length} note="Novas ofertas" trend={months.map((month) => month.value)} icon={<Sparkles size={16} aria-hidden="true" />} />
    </div>
    <div className="overview-grid">
      <section className="panel"><DonutChart title="Ofertas por situação" center={String(rows.length)} centerLabel="ofertas" slices={[
        { label: "Ativas", value: active.length, display: String(active.length), color: "var(--chart-2)" },
        { label: "Vencidas", value: expired, display: String(expired), color: "var(--chart-3)" },
        { label: "Revogadas", value: revoked, display: String(revoked), color: "var(--chart-4)" },
      ]} /></section>
      <section className="panel"><MonthBars title="Concedidas por mês" caption="Últimos 6 meses" points={months.map((month) => ({ ...month, display: `${month.value} oferta(s)` }))} /></section>
    </div>
  </>;
}
