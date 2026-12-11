import type { ReactNode } from "react";
import { ActionMenu } from "@/components/action-menu";
import { ModalAction } from "@/components/modal-action";
import { randomUUID } from "node:crypto";
import { PendingSubmit } from "@/components/pending-submit";
import { saveAgendaContact } from "@/app/actions/panel-completion";
import { storeContactPhone } from "@/lib/store/list-filters";

export function AgendaContact({ item, today, filters, children }: {
  item: { kind: string; source_id: string; due_on: string | null; version: string; phone?: string | null };
  children?: ReactNode;
  today: string; filters: {page:number;query:string;kind:string;period:string};
}) {
  const phone = storeContactPhone(item.phone ?? "");
  return <div className="agenda-event-actions">
    <ModalAction label={item.kind === "quotation_expiry" ? "Atualizar validade" : "Registrar contato"} title="Registrar contato ou reagendar" triggerClassName="chronicle-button">
      <form action={saveAgendaContact} className="form-grid agenda-contact-form">
        {Object.entries({kind:item.kind,id:item.source_id,version:item.version,request_key:randomUUID(),pagina:String(filters.page),q:filters.query,tipo:filters.kind,periodo:filters.period}).map(([key,value])=><input type="hidden" name={key} value={value} key={key}/>)}
        <p className="form-microcopy form-field-wide">Seu usuário ficará registrado como responsável por este contato. A data será atualizada no registro de origem.</p>
        <label className="form-field form-field-wide">Resultado do contato<textarea name="result" required minLength={3} maxLength={500} rows={3}/></label>
        <label className="form-field">{item.kind === "quotation_expiry" ? "Nova validade do orçamento" : "Próximo retorno (opcional)"}<input type="date" name="next_on" required={item.kind === "quotation_expiry"} min={today} max="2099-12-31" defaultValue={item.due_on && item.due_on>=today ? item.due_on : ""}/></label>
        {item.kind!=="quotation_expiry" && <p className="form-microcopy form-field-wide">Deixe a data em branco para retirar o agendamento. O caso continuará em aberto no módulo de origem.</p>}
        <div className="form-field-wide"><PendingSubmit className="button-primary">Salvar contato e data</PendingSubmit></div>
      </form>
    </ModalAction>
    {(phone || children) && <ActionMenu label="Mais ações" title="Opções do compromisso">
      {phone && <><a className="chronicle-button" href={'tel:+' + phone}>Ligar</a><a className="chronicle-button" href={'https://wa.me/' + phone} target="_blank" rel="noreferrer">WhatsApp</a></>}
      {children}
    </ActionMenu>}
  </div>;
}
