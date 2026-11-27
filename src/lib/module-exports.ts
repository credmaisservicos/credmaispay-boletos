import { commercialDate, commercialSearch, commercialUuid } from "@/lib/commercial-reporting";
import { fieldFilters } from "@/lib/commercial-alerts.mjs";
import { agendaFilters } from "@/lib/store/agenda.mjs";
import { todayInBrazil } from "@/lib/ui/labels";
import { aftersaleFilters } from "@/lib/store-modules";

export type ExportArea = "operador" | "loja" | "rua";
const modules: Record<ExportArea, string[]> = {
  operador: ["custos", "prospeccao", "funil"],
  loja: ["orcamentos", "interesses", "pos-venda", "agenda", "funil"],
  rua: ["oportunidades", "metas"],
};
export const isExportModule = (area: ExportArea, module: string) => modules[area].includes(module);
const text = (value: unknown) => typeof value === "string" ? value.trim() : "";
const month = (value: unknown, today: string, field = false) => /^\d{4}-(0[1-9]|1[0-2])$/.test(text(value)) && commercialDate(`${text(value)}-01`) && (!field || (text(value)>="2020-01" && text(value)<="2099-12")) ? `${text(value)}-01` : `${today.slice(0, 7)}-01`;
const keysFor = (module: string) => module === "orcamentos" ? ["o_q","o_filtro","o_de","o_ate"] : module === "interesses" ? ["i_q","i_filtro","i_de","i_ate"] : module === "agenda" ? ["q","tipo","periodo"] : module === "funil" ? ["de","ate","loja","vendedor"] : module === "oportunidades" ? ["q","etapa","responsavel","retorno","ate"] : module === "metas" ? ["mes"] : module === "custos" ? ["mes","q","filtro","categoria"] : module === "pos-venda" ? ["q","filtro","de","ate","pv_etapa","pv_prazo"] : ["q","responsavel","filtro","de","ate"];

export function moduleExportHref(area: ExportArea, module: string, params: Record<string, unknown>) {
  const query = new URLSearchParams({ modulo: module });
  for (const key of keysFor(module)) if (typeof params[key] === "string" && params[key]) query.set(key, params[key] as string);
  return `/${area}/exportar-modulos?${query}`;
}

/** Normalize with the same helpers as each screen, excluding focus IDs and pagination. */
export function moduleExportFilters(area: ExportArea, module: string, params: Record<string, unknown>, today = todayInBrazil()): Record<string, string | null> {
  if (!isExportModule(area, module)) throw new Error("Módulo inválido.");
  if (module === "agenda") { const f = agendaFilters(params as Record<string, string | string[] | undefined>); return { query: f.query, kind: f.kind, period: f.period }; }
  if (module === "funil") return { from: commercialDate(params.de) ?? `${today.slice(0,7)}-01`, until: commercialDate(params.ate) ?? today, store: commercialUuid(params.loja), seller: commercialUuid(params.vendedor) };
  if (module === "metas") return { month: month(params.mes, today, true) };
  if (module === "oportunidades") { const f = fieldFilters(params); return { month: month(null, today), query: f.q, stage: f.stage, owner: f.owner, notice: f.notice, until: f.until || null }; }
  const prefix = module === "orcamentos" ? "o_" : module === "interesses" ? "i_" : "";
  let stage = text(params[`${prefix}filtro`]);
  if (module === "custos" && !["planned","paid","cancelled"].includes(stage)) stage = "";
  if (module === "prospeccao" && !["new","contacted","negotiating","forwarded","closed","lost"].includes(stage)) stage = "";
  if (module === "pos-venda" && !["active","paid","cancelled"].includes(stage)) stage = "";
  return { query: commercialSearch(params[`${prefix}q`]), stage, from: commercialDate(params[`${prefix}de`]), until: commercialDate(params[`${prefix}ate`]),
    ...(module === "pos-venda" ? aftersaleFilters(params) : {}),
    ...(module === "custos" ? { month: month(params.mes, today), category: ["administrativo","pessoal","tecnologia","comercial","tributos","outras_tarifas","outros"].includes(text(params.categoria)) ? text(params.categoria) : "" } : {}),
    ...(module === "prospeccao" ? { owner: commercialUuid(params.responsavel), closed: stage ? "" : text(params.filtro) ? text(params.filtro) === "encerrados" ? "closed" : "open" : "" } : {}),
  };
}

export function exportCents(value: unknown) {
  if ((typeof value === "number" && !Number.isSafeInteger(value)) || !/^-?\d+$/.test(String(value))) throw new Error("Valor monetário inválido.");
  const cents = BigInt(String(value)), zero=BigInt(0), hundred=BigInt(100), absolute = cents < zero ? -cents : cents;
  return `${cents < zero ? "-" : ""}${absolute / hundred},${String(absolute % hundred).padStart(2,"0")}`;
}
type Column = [key: string, label: string, format?: "money" | "bps" | "date" | "datetime"];
const columns: Record<string, Column[]> = {
  custos: [["id","ID"],["competence","Competência","date"],["category","Categoria (código)"],["description","Descrição"],["amount_cents","Valor (R$)","money"],["status","Situação (código)"]],
  prospeccao: [["id","ID"],["name","Loja prospectada"],["contact","Contato comercial"],["owner_id","Responsável (ID)"],["stage","Etapa (código)"],["next_contact_on","Próximo retorno","date"]],
  orcamentos: [["id","ID"],["customer_name","Cliente"],["description","Produto"],["amount_cents","Valor desejado (R$)","money"],["entry_cents","Entrada desejada (R$)","money"],["installment_count","Parcelas"],["payment_frequency","Periodicidade (código)"],["stage","Etapa (código)"],["valid_until","Válido até","date"],["next_contact_on","Próximo contato","date"],["created_at","Criado em (Brasília)","datetime"]],
  interesses: [["id","ID"],["contact_name","Contato autorizado"],["contact_phone","Telefone autorizado"],["description","Interesse"],["amount_cents","Valor desejado (R$)","money"],["entry_cents","Entrada desejada (R$)","money"],["stage","Etapa (código)"],["created_at","Criado em (Brasília)","datetime"]],
  "pos-venda": [["id","Venda (ID)"],["protocol","Protocolo"],["description","Produto"],["sale_amount_cents","Valor da venda (R$)","money"],["status","Situação da venda (código)"],["created_at","Venda criada em (Brasília)","datetime"],["aftersale_kind","Último evento (código)"],["scheduled_on","Data informada no último evento","date"],["deadline_state","Prazo atual (código)"]],
  agenda: [["id","Item"],["kind","Tipo (código)"],["customer_name","Cliente"],["title","Descrição"],["due_on","Data prevista","date"],["status","Situação (código)"]],
  oportunidades: [["id","ID"],["full_name","Nome"],["phone","Telefone"],["interest","Interesse"],["owner_name","Responsável"],["stage","Etapa (código)"],["return_on","Próximo retorno","date"],["application_id","Proposta vinculada (ID)"],["sale_status","Situação da venda (código)"]],
  metas: [["seller_id","Vendedor (ID)"],["name","Nome"],["month","Mês","date"],["visits","Meta de visitas"],["actual_visits","Visitas registradas"],["opportunities","Meta de oportunidades"],["actual_opportunities","Oportunidades criadas"],["conversions","Meta de fichas convertidas"],["actual_conversions","Fichas com venda no mês"],["proposals","Propostas criadas no mês (sem rascunhos)"],["sales","Vendas reais no mês"],["sales_cents","Valor das vendas reais (R$)","money"],["overdue","Retornos vencidos hoje"],
    ["sales_target_cents","Meta de vendas (R$)","money"],["max_delinquency_bps","Inadimplência máxima (%)","bps"],["due_installments","Parcelas do mês com vencimento passado"],["overdue_installments","Parcelas em atraso hoje"],["delinquency_bps","Inadimplência das parcelas do mês (%)","bps"]],
  funil: [["section","População"],["metric","Indicador"],["value","Quantidade"],["base","Base de interesses (somente coorte)"],["sales_cents","Valor de vendas efetivadas (R$)","money"],["from","Desde","date"],["until","Até","date"]],
};
export function moduleExportTable(area: ExportArea, module: string, rows: Record<string, unknown>[]) {
  if (!isExportModule(area, module)) throw new Error("Módulo inválido.");
  const fields = columns[module];
  return { header: fields.map(([,label])=>label), rows: rows.map(row=>fields.map(([key,,format])=>{
    if(module==="interesses"&&!row.contact_shared_at&&(key==="contact_name"||key==="contact_phone"))return "";
    const value=row[key];if(value===null||value===undefined)return "";
    if(format==="money"||format==="bps")return exportCents(value);
    if(format==="date")return String(value).slice(0,10).split("-").reverse().join("/");
    if(format==="datetime")return new Intl.DateTimeFormat("pt-BR",{timeZone:"America/Sao_Paulo",dateStyle:"short",timeStyle:"short"}).format(new Date(String(value)));
    return String(value);
  })) };
}
