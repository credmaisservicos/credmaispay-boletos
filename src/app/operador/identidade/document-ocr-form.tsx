"use client";

import { useActionState } from "react";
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
  return <form action={runOcr} className="inline-actions">
    <input type="hidden" name="id" value={id} />
    {state.status === "idle"
      ? <button className="button-secondary" type="submit" disabled={pending}>{pending ? "Lendo o documento…" : "Conferir CPF com OpenAI"}</button>
      : <p className="status-explainer" role="status">{RESULTS[state.status]}</p>}
  </form>;
}
