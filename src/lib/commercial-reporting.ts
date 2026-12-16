import { todayInBrazil } from "./format.ts";

export const COMMERCIAL_PAGE_SIZE = 20;
export type CommercialFunnel = { interests: number; quotes: number; proposals: number; approved: number; sales: number; sales_cents: number; cohort: { interests: number; quotes: number; proposals: number; approved: number; sales: number } };
export function commercialPeriod(params: Record<string, string | undefined>) {
 const today = todayInBrazil();
 return { from: commercialDate(params.de) ?? `${today.slice(0, 7)}-01`, until: commercialDate(params.ate) ?? today, store: commercialUuid(params.loja), seller: commercialUuid(params.vendedor) };
}
export function commercialRange(value?: string) {
 const number=Number(value), page=Number.isSafeInteger(number)&&number>0?Math.min(number,1000000):1;
 return {page,from:(page-1)*COMMERCIAL_PAGE_SIZE,to:page*COMMERCIAL_PAGE_SIZE-1};
}
export function commercialHref(path:string,params:Record<string,string|undefined>,key:string,page:number){
 const query=new URLSearchParams();for(const [name,value] of Object.entries(params))if(typeof value==="string"&&value)query.set(name,value);
 query.set(key,String(page));return `${path}?${query}`;
}
export function conversionPercent(numerator:number,denominator:number){return denominator>0?Math.round(numerator/denominator*10000)/100:null;}
export function commercialSearch(value?:unknown){return (typeof value==="string"?value:'').trim().slice(0,80).replace(/[%_\\]/g,'');}
export function commercialUuid(value?:unknown){return typeof value==="string"&&value&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)?value:null;}
export type CommercialPage<T>={items:T[];total:number};

export function commercialDate(value?:unknown){if(typeof value!=="string"||!value||value.startsWith('0000')||!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;const date=new Date(`${value}T12:00:00Z`);return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value?value:null;}

export function commercialHiddenParams(params:Record<string,string|undefined>,owned:string[]){
 const allowed=/^(?:(?:o_|i_|h_)?(?:q|filtro|de|ate|pagina)|mes|categoria|responsavel|editar|interesse|cliente_q|venda|valor|entrada|parcelas|frequencia|pv_etapa|pv_prazo)$/;
 return Object.entries(params).filter((entry):entry is [string,string]=>typeof entry[1]==="string"&&Boolean(entry[1])&&allowed.test(entry[0])&&!owned.includes(entry[0]));
}

export function commercialParams(params:Record<string,unknown>):Record<string,string|undefined>{return Object.fromEntries(Object.entries(params).filter((entry):entry is [string,string]=>typeof entry[1]==="string"));}

export function commercialFocusHref(path:string,params:Record<string,string|undefined>,key:string,id:string){const query=new URLSearchParams(commercialHiddenParams(params,['editar','interesse','venda','h_pagina']));query.set(key,id);return `${path}?${query}`;}
