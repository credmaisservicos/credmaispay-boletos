import { manageApplicationRecord } from "@/app/actions/application-management";
import { ActionMenu } from "@/components/action-menu";
import { ConfirmAction } from "@/components/confirm-action";
import type { ReactNode } from "react";
export function ApplicationManagementMenu({id,status,archived,discarded=false,operator=false,children}:{id:string;status:string;archived:boolean;discarded?:boolean;operator?:boolean;children?:ReactNode}) {
  return <ActionMenu title="Ações da solicitação">
    {children}
    {!operator && <ConfirmAction action={manageApplicationRecord} hidden={{id,operation:"duplicate"}} label="Duplicar como novo rascunho" warning="Cria nova solicitação com as condições comerciais. Será preciso conferir dados e taxas, obter nova autorização e enviar novos documentos. Nenhum aceite ou aprovação é copiado." confirmLabel="Criar novo rascunho"/>}
    {["rejected","cancelled","sale_completed","expired"].includes(status) && <ConfirmAction action={manageApplicationRecord} hidden={{id,operation:archived?"restore":"archive"}} label={archived?"Restaurar solicitação":"Arquivar solicitação"} warning="Preserva a análise, o contrato e todo o histórico financeiro. As cobranças e os saldos continuam ativos." confirmLabel={archived?"Restaurar esta solicitação":"Arquivar esta solicitação"}/>}
    {!operator && status==="draft" && <ConfirmAction action={manageApplicationRecord} hidden={{id,operation:discarded?"recover":"discard"}} label={discarded?"Restaurar rascunho":"Descartar rascunho"} warning="Somente rascunhos sem envio, análise, venda ou documentos registrados podem ser descartados. O rascunho permanece recuperável no filtro Descartados." confirmLabel={discarded?"Restaurar este rascunho":"Descartar este rascunho"}/>}
  </ActionMenu>;
}
