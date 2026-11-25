"use client";

import { useActionState, useRef, useState } from "react";
import { Mail, RotateCcw, Save, Send } from "lucide-react";
import { saveMessageTemplate } from "@/app/actions/operations";
import { sendMessageTemplateTest, type MessageTestState } from "@/app/actions/message-test";
import { PendingSubmit } from "@/components/pending-submit";
import { MESSAGE_PLACEHOLDERS, renderMessage, sampleValues, type MessageKey } from "@/lib/messages/templates";

/** One template: form on the left, the message as the customer sees it on the right, updated while typing. */
export function MessageEditor({ messageKey, channel, hint, subject: initialSubject, body: initialBody, custom }: { messageKey: MessageKey; channel: "email" | "whatsapp"; hint: string; subject: string | null; body: string; custom: boolean }) {
  const [subject, setSubject] = useState(initialSubject ?? "");
  const [body, setBody] = useState(initialBody);
  const area = useRef<HTMLTextAreaElement>(null);
  const [test, testAction, testing] = useActionState<MessageTestState, FormData>(sendMessageTemplateTest, {});
  const sample = sampleValues();
  const insert = (field: string) => {
    const el = area.current;
    const start = el?.selectionStart ?? body.length, end = el?.selectionEnd ?? body.length;
    setBody(`${body.slice(0, start)}${field}${body.slice(end)}`);
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(start + field.length, start + field.length); });
  };
  return <div className="msg-editor task-split">
    <form action={saveMessageTemplate} className="decision-form">
      <input type="hidden" name="key" value={messageKey} />
      <p className="form-microcopy !m-0">{hint}</p>
      {channel === "email" && <div className="form-field"><label htmlFor="msg-subject">Assunto</label><input id="msg-subject" name="subject" value={subject} onChange={(event) => setSubject(event.target.value)} minLength={3} maxLength={200} required /></div>}
      <div className="form-field"><label htmlFor="msg-body">Texto</label><textarea id="msg-body" ref={area} name="body" rows={12} value={body} onChange={(event) => setBody(event.target.value)} minLength={20} maxLength={4000} required /></div>
      <div className="msg-fields" role="group" aria-label="Inserir campo no texto">{MESSAGE_PLACEHOLDERS.map((item) => <button key={item.key} type="button" className="ob-chip" title={item.label} onClick={() => insert(item.key)}>{item.key}</button>)}</div>
      <div className="inline-actions">
        <PendingSubmit className="button-primary" pendingLabel="Salvando…"><Save size={14} aria-hidden="true" /> Salvar texto</PendingSubmit>
        {custom && <button className="button-secondary" type="submit" name="reset" value="1" formNoValidate><RotateCcw size={14} aria-hidden="true" /> Voltar ao padrão</button>}
        <button className="button-secondary" type="submit" formAction={testAction} disabled={testing}><Send size={14} aria-hidden="true" /> {testing ? "Enviando teste…" : `Testar envio (${channel === "email" ? "meu e-mail" : "meu WhatsApp"})`}</button>
      </div>
      <p className="form-microcopy !m-0">O teste usa o texto da tela com dados de exemplo e vai só para você. Limite de 5 por hora.</p>
      {test.message && <p className={test.tone === "ok" ? "info-banner" : "form-error"} role={test.tone === "ok" ? "status" : "alert"}>{test.message}</p>}
    </form>
    <div className="msg-preview" aria-live="polite">
      <p className="ob-quiet"><span className="ob-dot" aria-hidden="true" /> Como o cliente vê, com dados de exemplo</p>
      {channel === "whatsapp"
        ? <div className="ob-phone"><p className="ob-bubble msg-bubble">{renderMessage(body, sample) || "O texto aparece aqui."}<small>10:00 ✓✓</small></p></div>
        : <div className="msg-mail"><p className="msg-mail-from"><Mail size={14} aria-hidden="true" /> CredMaisPay</p><strong>{renderMessage(subject, sample) || "Assunto do e-mail"}</strong><div className="msg-mail-body">{renderMessage(body, sample) || "O texto aparece aqui."}</div><span className="msg-mail-button">Abrir boleto</span></div>}
    </div>
  </div>;
}
