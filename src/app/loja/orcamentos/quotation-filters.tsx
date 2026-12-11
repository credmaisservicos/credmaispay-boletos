import { ListToolbar } from "@/components/ui/list-toolbar";
import { commercialDate, commercialHiddenParams, commercialSearch } from "@/lib/commercial-reporting";
import { formatDay } from "@/lib/ui/labels";

export function QuotationFilters({ params, prefix, stages, id, label }: {
  params: Record<string, string | undefined>;
  prefix: "o_" | "i_";
  stages: Record<string, string>;
  id: string;
  label: string;
}) {
  const [queryKey, stageKey, fromKey, untilKey, pageKey] = ["q", "filtro", "de", "ate", "pagina"].map(key => prefix + key);
  const query = commercialSearch(params[queryKey]);
  const stage = params[stageKey] ?? "";
  const from = commercialDate(params[fromKey]);
  const until = commercialDate(params[untilKey]);
  const hidden = Object.fromEntries(commercialHiddenParams(params, [queryKey, stageKey, fromKey, untilKey, pageKey]));
  const href = (excluded: string[]) => {
    const next = new URLSearchParams(commercialHiddenParams(params, [pageKey, ...excluded]));
    return `/loja/orcamentos${next.size ? `?${next}` : ""}#${id}`;
  };
  const active = [
    ...(query ? [{ label: query, removeHref: href([queryKey]) }] : []),
    ...(stage && Object.hasOwn(stages, stage) ? [{ label: stages[stage], removeHref: href([stageKey]) }] : []),
    ...(from ? [{ label: `Desde ${formatDay(from)}`, removeHref: href([fromKey]) }] : []),
    ...(until ? [{ label: `Até ${formatDay(until)}`, removeHref: href([untilKey]) }] : []),
  ];
  return <ListToolbar action={`/loja/orcamentos#${id}`} label={label} hidden={hidden}
    search={{ name: queryKey, value: query, maxLength: 80, placeholder: "Cliente ou descrição" }}
    filters={<>
      <label>Situação<select name={stageKey} defaultValue={stage}><option value="">Todas</option>{Object.entries(stages).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>
      <label>Desde<input type="date" name={fromKey} defaultValue={from ?? ""} /></label>
      <label>Até<input type="date" name={untilKey} defaultValue={until ?? ""} /></label>
    </>}
    filterCount={active.length - Number(Boolean(query))}
    active={active} clearHref={active.length ? href([queryKey, stageKey, fromKey, untilKey]) : undefined} />;
}
