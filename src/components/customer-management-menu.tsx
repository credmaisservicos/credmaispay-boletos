import Link from "next/link";
import type { ReactNode } from "react";
import { manageCustomerRegistration } from "@/app/actions/customer-management";
import { ActionMenu } from "@/components/action-menu";
import { ConfirmAction } from "@/components/confirm-action";
export function CustomerManagementMenu({id,archived,operator=false,children}:{id:string;archived:boolean;operator?:boolean;children?:ReactNode}) {
  return <ActionMenu title="Ações do cadastro">
    {children}
    <Link className="table-link" href={`${operator?"/operador":"/loja"}/clientes/${id}/editar`}>Editar cadastro</Link>
    <ConfirmAction action={manageCustomerRegistration} hidden={{id,operation:archived?"restore":"archive"}} label={archived?"Restaurar cadastro":"Arquivar cadastro"} warning="O histórico, as compras e as dívidas permanecem disponíveis. Cadastros com saldo em aberto continuam na lista operacional e nos filtros financeiros até a quitação." confirmLabel={archived?"Restaurar este cadastro":"Arquivar este cadastro"}/>
    <ConfirmAction action={manageCustomerRegistration} hidden={{id,operation:"delete"}} label="Excluir cadastro nunca utilizado" warning="Exclui somente cadastro sem proposta, notas, referências ou histórico de acesso. Cadastros utilizados devem ser arquivados." confirmLabel="Excluir definitivamente este cadastro"/>
  </ActionMenu>;
}
