import type { SupabaseClient } from "@supabase/supabase-js";
import { ShieldAlert, ShieldCheck, ShieldMinus, ShieldPlus } from "lucide-react";
import { DonutChart } from "@/components/charts";
import { MonthBars } from "@/components/month-bars";
import { Metric } from "@/components/ui";
import { lastMonths, monthOf } from "./month-keys";

const clock = () => Date.now();

/** Internal CPF restrictions: active, with an open application, added and removed in 30 days, and the history. */
export async function RestrictionOverview({ client, withOpenApplication }: { client: SupabaseClient; withOpenApplication: number }) {
  const { data } = await client.from("cpf_restrictions").select("created_at, removed_at").limit(10000);
  const rows = (data ?? []) as { created_at: string; removed_at: string | null }[];
  const now = clock(), recent = (iso: string | null) => Boolean(iso) && now - Date.parse(String(iso)) < 30 * 86_400_000;
  const active = rows.filter((row) => !row.removed_at).length, removed = rows.length - active;
  const months = lastMonths(6, now).map((month) => ({ ...month, value: rows.filter((row) => monthOf(row.created_at) === month.key).length }));
  return <>
    <div className="metric-grid">
      <Metric label="CPFs restritos" value={active} note="Aparecem como aviso na análise" icon={<ShieldAlert size={16} aria-hidden="true" />} />
      <Metric label="Com solicitação aberta" value={withOpenApplication} note="Confira antes de decidir" accent={withOpenApplication > 0} icon={<ShieldMinus size={16} aria-hidden="true" />} />
      <Metric label="Incluídos em 30 dias" value={rows.filter((row) => recent(row.created_at)).length} note="Novas marcações" icon={<ShieldPlus size={16} aria-hidden="true" />} />
      <Metric label="Retirados em 30 dias" value={rows.filter((row) => recent(row.removed_at)).length} note="O histórico fica guardado" icon={<ShieldCheck size={16} aria-hidden="true" />} />
    </div>
    <div className="overview-grid">
      <section className="panel"><DonutChart title="Situação das marcações" center={String(rows.length)} centerLabel="marcações" slices={[
        { label: "Ativas", value: active, display: String(active), color: "var(--chart-4)" },
        { label: "Retiradas", value: removed, display: String(removed), color: "var(--chart-2)" },
      ]} /></section>
      <section className="panel"><MonthBars title="Inclusões por mês" caption="Últimos 6 meses" points={months.map((month) => ({ ...month, display: `${month.value} CPF(s)` }))} /></section>
    </div>
  </>;
}
