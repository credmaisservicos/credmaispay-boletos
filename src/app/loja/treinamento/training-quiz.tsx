"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { completeTraining } from "@/app/actions/wave3";

const QUIZ: Record<string, { question: string; options: string[]; answer: number }[]> = {
  ficha: [
    { question: "Os dados da ficha devem ser…", options: ["Como o cliente lembrar", "Iguais aos do documento", "Só o nome e o CPF"], answer: 1 },
    { question: "Quantos meses de extrato enviar?", options: ["1", "3", "12"], answer: 1 },
  ],
  venda: [
    { question: "Antes do aceite no balcão é preciso…", options: ["Confirmar o código do cliente", "Imprimir o carnê", "Nada"], answer: 0 },
    { question: "A aprovação…", options: ["Vale para sempre", "Tem validade", "Vale só no dia"], answer: 1 },
  ],
  cobranca: [
    { question: "Quem cobra as parcelas?", options: ["A loja", "A CredMaisPay", "O vendedor"], answer: 1 },
    { question: "Cliente atrasou. O que orientar?", options: ["Pagar no caixa da loja", "Pagar pelo app ou pedir acordo", "Esperar"], answer: 1 },
  ],
};

/** Quiz of one training module; the result is saved for the person (and seen by the store admin). */
export function TrainingQuiz({ module }: { module: string }) {
  const router = useRouter();
  const questions = QUIZ[module] ?? [];
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [result, setResult] = useState<number | null>(null);
  const submit = async () => {
    const score = Math.round(questions.filter((question, index) => answers[index] === question.answer).length / questions.length * 100);
    setResult(score);
    if (score >= 50) { await completeTraining(module, score); router.refresh(); }
  };
  return <div className="quiz">
    {questions.map((question, index) => <fieldset key={question.question}><legend>{question.question}</legend>
      {question.options.map((option, choice) => <label key={option} className="cancel-confirm"><input type="radio" name={`${module}-${index}`} checked={answers[index] === choice} onChange={() => setAnswers((current) => ({ ...current, [index]: choice }))} /> {option}</label>)}
    </fieldset>)}
    <button className="button-secondary" type="button" disabled={Object.keys(answers).length < questions.length} onClick={() => void submit()}>Conferir respostas</button>
    {result !== null && <p className={result >= 50 ? "info-banner" : "form-error"} role="status">{result}% de acertos. {result >= 50 ? "Módulo concluído!" : "Releia o módulo e tente de novo."}</p>}
  </div>;
}
