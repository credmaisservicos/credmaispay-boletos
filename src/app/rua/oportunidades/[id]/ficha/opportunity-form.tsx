"use client";

import { useActionState, useState } from "react";
import { submitOpportunityForm } from "@/app/actions/customer-field-modules";
import { PendingSubmit } from "@/components/pending-submit";
import { FieldBuyerCompany, type FieldBuyerType } from "../../../buyer-company-form";

export function OpportunityForm({ id, allowCompany }: { id: string; allowCompany: boolean }) {
  const [state, action] = useActionState(submitOpportunityForm, {});
  const values = state.values ?? {};
  const [buyerType, setBuyerType] = useState<FieldBuyerType>(allowCompany ? "company" : "individual");
  const company = allowCompany && buyerType === "company";

  return <form key={JSON.stringify(values)} action={action} className="capp-form">
    <input type="hidden" name="id" value={id} />
    {allowCompany && <FieldBuyerCompany prefix="op-company" type={buyerType} onChange={setBuyerType} values={values} />}
    <label htmlFor="op-cpf">{company ? "CPF do representante" : "CPF do cliente"}</label>
    <input id="op-cpf" name="cpf" required inputMode="numeric" maxLength={14} defaultValue={values.cpf} />
    <label className="capp-check">
      <input name="consent" type="checkbox" value="yes" required defaultChecked={values.consent === "yes"} />
      {company ? "O representante autorizou a loja e a CredMaisPay a usar estes dados para analisar o crédito da empresa."
        : "O cliente autorizou a loja e a CredMaisPay a usar seus dados para analisar o crédito."}
    </label>
    <p className="capp-muted">{company
      ? "O nome e o telefone deste contato serão usados como os do representante. CPF e CNPJ serão enviados somente à ficha de crédito."
      : "O CPF será enviado somente à ficha de crédito."} A próxima tela traz o link para enviar os documentos.</p>
    {state.message && <p className="capp-toast is-bad" role="alert">{state.message}</p>}
    <PendingSubmit className="capp-button">Enviar ficha à loja</PendingSubmit>
  </form>;
}
