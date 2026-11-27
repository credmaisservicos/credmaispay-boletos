"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { requireOperatorPermission } from "@/lib/operator/context";
import { PROVISION_LABELS, readPortfolioFilter } from "@/lib/operator/portfolio-report";
import { REPORT_PERIODS } from "@/lib/queries/reports";

const field = (form: FormData, key: string) => {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
};
const bps = (value: string) => {
  const parts = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(value);
  return parts ? Number(parts[1]) * 100 + Number((parts[2] ?? "").padEnd(2, "0")) : NaN;
};
export type ProvisionState = { error?: string; values?: string[] };

export async function saveProvisionPolicy(_state: ProvisionState, form: FormData): Promise<ProvisionState> {
  const { client } = await requireOperatorPermission("admin");
  const values = PROVISION_LABELS.map((_, index) => field(form, `rate_${index + 1}`).slice(0, 7));
  const rates = values.map(bps);
  const version = Number(field(form, "version"));
  if (!Number.isSafeInteger(version) || version < 1 || rates.some(rate => !Number.isInteger(rate) || rate < 0 || rate > 10000))
    return { values, error: "Informe um percentual de 0% a 100% em cada faixa." };
  const filters = readPortfolioFilter({ loja: field(form, "loja"), segmento: field(form, "segmento") });
  const period = REPORT_PERIODS.find(item => item.key === field(form, "periodo"));
  const params = new URLSearchParams({ ...(filters.store ? { loja: filters.store } : {}), ...(filters.segment ? { segmento: filters.segment } : {}),
    ...(period ? { periodo: period.key } : {}), ...(field(form, "comparar") === "1" ? { comparar: "1" } : {}) });
  await requireFreshMfa(client, `/operador/relatorios${params.size ? `?${params}` : ""}#provisao`);
  try {
    const { data, error } = await client.rpc("configure_operator_provision", { p_expected_version: version, p_rates: rates });
    if (data === "changed") return { values, error: "Os percentuais mudaram. Atualize a tela e confira a versão atual." };
    if (error || (data !== "saved" && data !== "unchanged")) return { values, error: "Não foi possível confirmar a configuração." };
  } catch { return { values, error: "A conexão falhou. Confira a versão atual antes de tentar de novo." }; }
  revalidatePath("/operador/relatorios");
  params.set("provisao", "1");
  redirect(`/operador/relatorios?${params}#provisao`);
}
