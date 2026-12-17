"use client";

import { useActionState, useRef, useState } from "react";
import { Mail, RotateCcw, Save, Send } from "lucide-react";
import { saveMessageTemplate } from "@/app/actions/operations";
import { sendMessageTemplateTest, type MessageTestState } from "@/app/actions/message-test";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { MESSAGE_PLACEHOLDERS, renderCustomerMessageBody, renderMessage, sampleValues, type MessageKey } from "@/lib/messages/templates";

export function AdminMessageEditor({ messageKey, channel, hint, subject: initialSubject, body: initialBody, custom }: { messageKey: MessageKey; channel: "email" | "whatsapp"; hint: string; subject: string | null; body: string; custom: boolean }) {
  const [subject, setSubject] = useState(initialSubject ?? "");
  const [body, setBody] = useState(initialBody);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [test, testAction, testing] = useActionState<MessageTestState, FormData>(sendMessageTemplateTest, {});
  const sample = sampleValues();
  const preview = renderCustomerMessageBody(messageKey, body, sample);

  const insert = (field: string) => {
    const element = textarea.current;
    const start = element?.selectionStart ?? body.length;
    const end = element?.selectionEnd ?? body.length;
    setBody(`${body.slice(0, start)}${field}${body.slice(end)}`);
    requestAnimationFrame(() => {
      element?.focus();
      element?.setSelectionRange(start + field.length, start + field.length);
    });
  };

  return <div className="a2-message-editor">
    <form action={saveMessageTemplate} className="a2-message-form">
      <input type="hidden" name="key" value={messageKey} />
      <p className="a2-helptext">{hint}</p>
      {channel === "email" && <label className="a2-field">Assunto
        <input name="subject" value={subject} onChange={(event) => setSubject(event.target.value)} minLength={3} maxLength={200} required />
      </label>}
      <label className="a2-field">Texto
        <textarea ref={textarea} name="body" rows={10} value={body} onChange={(event) => setBody(event.target.value)} minLength={20} maxLength={4000} required />
      </label>
      <div className="a2-message-fields" aria-label="Inserir campo no texto">
        <span>Inserir campo</span>
        {MESSAGE_PLACEHOLDERS.map((field) => <button key={field.key} type="button" title={field.label} onClick={() => insert(field.key)}>{field.key}</button>)}
      </div>
      <div className="a2-option-row">
        <AdminSubmit pendingLabel="Salvando…"><Save size={14} aria-hidden="true" /> Salvar texto</AdminSubmit>
        {custom && <AdminSubmit className="is-secondary" name="reset" value="1" formNoValidate><RotateCcw size={14} aria-hidden="true" /> Voltar ao padrão</AdminSubmit>}
        <AdminSubmit className="is-secondary" formAction={testAction} disabled={testing}><Send size={14} aria-hidden="true" /> {testing ? "Enviando teste…" : `Testar envio (${channel === "email" ? "meu e-mail" : "meu WhatsApp"})`}</AdminSubmit>
      </div>
      <p className="a2-helptext">O teste usa o texto e dados de exemplo e só é enviado para você. Limite de 5 por hora.</p>
      {test.message && <div className={`a2-alert is-${test.tone === "ok" ? "success" : "danger"}`} role={test.tone === "ok" ? "status" : "alert"}>{test.message}</div>}
    </form>
    <section className="a2-message-preview" aria-live="polite" aria-label="Prévia com dados de exemplo">
      <p>Prévia para o cliente</p>
      {channel === "whatsapp"
        ? <blockquote>{preview}<small>10:00 · entregue</small></blockquote>
        : <article><header><Mail size={14} aria-hidden="true" /> CredCompras</header><strong>{renderMessage(subject, sample) || "Assunto do e-mail"}</strong><div>{preview}</div></article>}
    </section>
  </div>;
}
