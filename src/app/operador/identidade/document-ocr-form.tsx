"use client";

import { useActionState } from "react";
import { AdminAlert } from "@/components/operator/admin-ui";
import type { ContractDocumentOcrState } from "@/lib/identity/contract-document-ocr";
import { readContractIdentityDocument } from "./actions";

const RESULTS = {
  unavailable: "A leitura assistida está indisponível. Confira o documento manualmente.",
  cpf_found: "A leitura assistida encontrou o CPF do cadastro. Confira os arquivos antes de decidir.",
  cpf_differs: "A leitura assistida indicou um CPF diferente do cadastro. Confira o documento manualmente.",
  cpf_unreadable: "A leitura assistida não conseguiu ler o CPF. Confira o documento manualmente.",
};

export function DocumentOcrForm({ id }: { id: string }) {
  const [state, runOcr, pending] = useActionState<ContractDocumentOcrState, FormData>(readContractIdentityDocument, { status: "idle" });
  return <form action={runOcr} className="a2-identity-ocr">
    <input type="hidden" name="id" value={id} />
    {state.status === "idle" ? <button className="a2-button" type="submit" disabled={pending}>{pending ? "Lendo documento…" : "Leitura assistida do CPF"}</button>
      : <AdminAlert tone={state.status === "cpf_found" ? "success" : state.status === "unavailable" ? "danger" : "warning"}>{RESULTS[state.status]}</AdminAlert>}
  </form>;
}
