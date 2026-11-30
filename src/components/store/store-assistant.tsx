"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { LoaderCircle, Send, Sparkles, X } from "lucide-react";
import { askStoreAssistantAction } from "@/app/actions/store-assistant";
import "./store-assistant.css";

type Message = { role: "user" | "assistant"; content: string; failed?: boolean };
const SUGGESTIONS = ["Como faço uma nova solicitação de crédito?", "Como envio o contrato para o cliente aceitar?", "Quando a loja recebe a antecipação?"];

/** Turns the /loja/... paths in an answer into links to the screens. */
function Answer({ text }: { text: string }) {
  return <>{text.replace(/\*\*|__|^#+\s*/gm, "").split(/(\/loja(?:\/[\w\-./?=&#]*)?)/g).map((part, index) => part.startsWith("/loja")
    ? <Link key={index} href={part.replace(/[.,;:)]+$/, "")}>{part.replace(/[.,;:)]+$/, "")}</Link>
    : <span key={index}>{part}</span>)}</>;
}

/** Floating AI assistant of the store panel: answers how to use the panel from the guides; sees no customer data. */
export function StoreAssistant() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [pending, startTransition] = useTransition();
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [messages, pending]);
  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  // Other screens (the help center) open the assistant with this event.
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener("cmp:assistant-open", show);
    return () => window.removeEventListener("cmp:assistant-open", show);
  }, []);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);

  const ask = (question: string) => {
    const text = question.trim();
    if (text.length < 3 || pending) return;
    const history = [...messages.filter((message) => !message.failed), { role: "user" as const, content: text }].slice(-12);
    setMessages((current) => [...current, { role: "user", content: text }]);
    setDraft("");
    startTransition(async () => {
      const reply = await askStoreAssistantAction(history.map(({ role, content }) => ({ role, content })));
      setMessages((current) => [...current, "text" in reply ? { role: "assistant", content: reply.text } : { role: "assistant", content: reply.error, failed: true }]);
    });
  };
  const submit = (event: FormEvent) => { event.preventDefault(); ask(draft); };

  return <>
    <button type="button" className="sa-fab" aria-expanded={open} aria-controls="store-assistant" onClick={() => setOpen((value) => !value)}>
      {open ? <X size={20} aria-hidden="true" /> : <Sparkles size={20} aria-hidden="true" />}<span>{open ? "Fechar" : "Assistente"}</span>
    </button>
    {open && <section id="store-assistant" className="sa-panel" role="dialog" aria-label="Assistente da CredMaisPay">
      <header className="sa-head">
        <div><strong><Sparkles size={15} aria-hidden="true" /> Assistente</strong><small>Tira dúvidas sobre o painel</small></div>
        <button type="button" className="sa-close" aria-label="Fechar o assistente" onClick={() => setOpen(false)}><X size={18} aria-hidden="true" /></button>
      </header>
      <div className="sa-body" aria-live="polite">
        {messages.length === 0 && <div className="sa-empty">
          <p>Pergunte como fazer qualquer coisa no painel. Exemplos:</p>
          {SUGGESTIONS.map((suggestion) => <button key={suggestion} type="button" className="sa-suggestion" onClick={() => ask(suggestion)}>{suggestion}</button>)}
        </div>}
        {messages.map((message, index) => <div key={index} className={`sa-msg is-${message.role}${message.failed ? " is-failed" : ""}`}>
          {message.role === "assistant" ? <Answer text={message.content} /> : message.content}
        </div>)}
        {pending && <div className="sa-msg is-assistant is-pending"><LoaderCircle size={15} className="animate-spin" aria-hidden="true" /> Pensando…</div>}
        <div ref={end} />
      </div>
      <form className="sa-form" onSubmit={submit}>
        <label className="screen-reader-only" htmlFor="sa-input">Sua pergunta</label>
        <textarea id="sa-input" ref={input} value={draft} rows={2} maxLength={1500} placeholder="Escreva sua dúvida…"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); ask(draft); } }} />
        <button type="submit" className="sa-send" disabled={pending || draft.trim().length < 3} aria-label="Enviar pergunta"><Send size={17} aria-hidden="true" /></button>
      </form>
      <p className="sa-note">Não digite CPF nem dados de clientes. As respostas são orientações; a decisão de crédito é sempre da equipe CredMaisPay.</p>
    </section>}
  </>;
}
