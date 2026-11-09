import Link from "next/link";
import { queueFilters,queueHref } from "@/lib/operator/task-queue.mjs";

export function ProtocolTaskLinks({kind,id}:{kind:"atendimento"|"pos-venda";id:string}){
 const href=queueHref(queueFilters({protocolo_tipo:kind,protocolo:id,escopo:"participating"}));
 return <div className="mt-3 flex flex-wrap gap-3"><Link className="button-secondary" href={`${href}&nova=1#nova-tarefa`}>Criar pendência</Link><Link className="table-link" href={`${href}#tarefas-protocolo`}>Ver minhas pendências deste protocolo</Link></div>;
}
