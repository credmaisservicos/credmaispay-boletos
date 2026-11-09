import { commercialHref,commercialHiddenParams, COMMERCIAL_PAGE_SIZE } from "@/lib/commercial-reporting";
import { ListPagination } from "@/components/list-pagination";
export function CommercialFilters({params,prefix="",stages,extra,extraKeys=[],dates=true,customer=false}:{params:Record<string,string|undefined>;prefix?:string;stages?:Record<string,string>;extra?:React.ReactNode;extraKeys?:string[];dates?:boolean;customer?:boolean}){
 const names=["busca","estado","de","ate"].map(key=>prefix+key);
 return <form method="get" className={customer?"capp-form p-4":"form-grid p-4"}><>{commercialHiddenParams(params,[...names,...extraKeys,prefix+"pagina"]).map(([key,value])=><input key={key} type="hidden" name={key} value={value}/>)}</>
 <label className="form-field">Buscar<input type="search" name={names[0]} maxLength={80} defaultValue={params[names[0]]}/></label>
 {stages&&<label className="form-field">Situação<select name={names[1]} defaultValue={params[names[1]]??""}><option value="">Todas</option>{Object.entries(stages).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>}
 {dates&&<><label className="form-field">Desde<input type="date" name={names[2]} defaultValue={params[names[2]]}/></label><label className="form-field">Até<input type="date" name={names[3]} defaultValue={params[names[3]]}/></label></>}{extra}<div className="inline-actions form-field-wide"><button className={customer?"capp-button is-secondary":"button-secondary"}>Filtrar</button></div></form>;
}
export function CommercialPagination({path,params,page,count,name="pagina"}:{path:string;params:Record<string,string|undefined>;page:number;count:number;name?:string}){return <ListPagination page={page} count={count} pageSize={COMMERCIAL_PAGE_SIZE} href={next=>commercialHref(path,params,name,next)}/>;}
