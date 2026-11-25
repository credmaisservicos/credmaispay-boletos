"use client";

import { useState, useTransition } from "react";
import { ArrowUpRight, LifeBuoy } from "lucide-react";
import Link from "next/link";
import { askSupportAssistant } from "@/app/actions/support-assistant";
import { SupportTicketForm } from "@/components/support-forms";
import { makeHelpReply, prepareHelp } from "@/lib/support-knowledge.mjs";
import { supportCategory } from "@/lib/support-form-state";

type Answer = NonNullable<Awaited<ReturnType<typeof askSupportAssistant>>>;
type Turn = { question: string; reply: Answer | null };

export function SupportAssistant({ unit, storeName, configured, previewAccess }: { unit: string; storeName: string; configured: boolean; previewAccess?: { finance: boolean; sales: boolean } }) {
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [handoff, setHandoff] = useState<Turn | null>(null);
  const [pending, startTransition] = useTransition();

  function ask(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitted = question.trim();
    if (pending || submitted.length < 4) return;
    startTransition(async () => {
      const prepared = previewAccess ? prepareHelp(submitted, previewAccess) : null;
      const reply = prepared ? makeHelpReply(prepared.best || null, prepared, "guias") : await askSupportAssistant(submitted).catch(() => null);
      setTurns(previous => [...previous.slice(-5), { question: submitted, reply }]);
      setQuestion("");
    });
  }

  return <details className="support-sheet support-help">
    <summary><LifeBuoy size={17} aria-hidden /> {configured ? "Perguntar ao assistente" : "Buscar uma resposta nos guias"}</summary>
    <div className="support-assistant">
      <p className="form-microcopy">Pergunte como usar o app. Para conferir um pagamento, acesso ou erro específico, fale com a equipe. Evite enviar senhas, códigos e dados de clientes aqui.</p>
      <ol className="support-help-turns" aria-live="polite" aria-relevant="additions text">
        {turns.map((turn, index) => <li key={index}>
          <p className="support-help-question">{turn.question}</p>
          <div className="support-help-answer">
            {turn.reply?.title && <strong>{turn.reply.title}</strong>}
            <p>{turn.reply?.text ?? "A consulta está indisponível. Você pode enviar a dúvida para a equipe."}</p>
            <div className="support-actions">
              {turn.reply?.href && <Link className="button-secondary" href={turn.reply.href}>Abrir tela ou guia <ArrowUpRight size={14} aria-hidden /></Link>}
              <button type="button" className="button-secondary" onClick={() => setHandoff(turn)}>{turn.reply?.kind === "answer" ? "Preciso de mais ajuda" : "Falar com a equipe"}</button>
            </div>
            {turn.reply?.kind === "answer" && <small>{turn.reply.mode === "ia" ? "Guia do app selecionado pelo assistente" : "Resposta dos guias do app"}</small>}
          </div>
        </li>)}
      </ol>
      <form className="support-search-row support-ask" onSubmit={ask}>
        <label htmlFor="support-question">Sua dúvida
          <input id="support-question" name="question" value={question} onChange={event => setQuestion(event.target.value)}
            minLength={4} maxLength={1200} required disabled={pending} autoComplete="off" placeholder="Como encontro um repasse?" />
        </label>
        <button type="submit" className="button-primary" disabled={pending || question.trim().length < 4}>{pending ? "Consultando…" : "Perguntar"}</button>
      </form>
      {handoff && <div className="support-help-handoff">
        <header className="support-heading"><h2>Enviar para a equipe</h2><button type="button" className="button-secondary" onClick={() => setHandoff(null)}>Cancelar</button></header>
        <p>Unidade atual <strong>{storeName}</strong>. Revise a descrição antes de abrir o chamado.</p>
        <SupportTicketForm draftKey={unit + ":" + handoff.question} operator={false} returnQuery="filtro=abertos"
          category={supportCategory(handoff.reply?.category)}
          initialValues={{ subject: (handoff.reply?.title ?? handoff.question).slice(0, 140), body: handoff.question + (handoff.reply?.title ? "\n\nGuia consultado: " + handoff.reply.title : "") }} />
      </div>}
    </div>
  </details>;
}
