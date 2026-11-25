"use client";

import { useState } from "react";

export function PublicMessagePreview({ id, required = false }: { id: string; required?: boolean }) {
  const [message, setMessage] = useState("");
  return <div className="form-field">
    <label htmlFor={id}>Mensagem no app do cliente{required ? "" : " (opcional)"}</label>
    <textarea id={id} name="public_message" required={required} minLength={required ? 3 : undefined} maxLength={500} rows={3}
      value={message} onChange={event => setMessage(event.currentTarget.value)} aria-describedby={id + "-help"} />
    <p id={id + "-help"} className="form-microcopy">Use este campo para o que o cliente pode ler. Escreva informações internas na nota da equipe.</p>
    <details className="mt-2"><summary className="disclosure-button">Conferir mensagem do cliente</summary><p className="whitespace-pre-wrap break-words">{message.trim() || "Sem mensagem escrita."}</p></details>
  </div>;
}
