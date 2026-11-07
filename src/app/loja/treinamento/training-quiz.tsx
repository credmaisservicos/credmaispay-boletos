"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { completeTraining } from "@/app/actions/wave3";
import { TRAINING_QUIZ, trainingScore } from "@/lib/store/training";

export function TrainingQuiz({ module, preview = false, disabled = false }: { module: string; preview?: boolean; disabled?: boolean }) {
  const router = useRouter();
  const questions = Object.hasOwn(TRAINING_QUIZ, module) ? TRAINING_QUIZ[module] : [];
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [result, setResult] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();
  const submit = () => startTransition(async () => {
    setError(""); setSaved(false);
    const values = questions.map((_, index) => answers[index]);
    const score = trainingScore(module, values);
    if (score === null) { setError("Responda todas as perguntas antes de conferir."); return; }
    setResult(score);
    if (score < 50 || preview) return;
    try {
      const response = await completeTraining(module, values);
      if (!response.ok) { setError(response.error); return; }
      setResult(response.score); setSaved(true); router.refresh();
    } catch { setError("Não foi possível salvar sua conclusão. Confira a conexão e tente novamente."); }
  });
  return <div className="quiz" aria-busy={pending}>
    {questions.map((question, index) => <fieldset key={question.question} disabled={pending || disabled}><legend>{index + 1}. {question.question}</legend>
      {question.options.map((option, choice) => <label key={option}><input type="radio" name={`${module}-${index}`} checked={answers[index] === choice} onChange={() => { setAnswers(current => ({ ...current, [index]: choice })); setResult(null); setSaved(false); setError(""); }} />{option}</label>)}
    </fieldset>)}
    <p className="form-microcopy" aria-live="polite">{Object.keys(answers).length} de {questions.length} perguntas respondidas.</p>
    <div className="inline-actions"><button className="button-secondary" type="button" disabled={pending || disabled || !questions.length || Object.keys(answers).length < questions.length} onClick={submit}>{pending ? "Salvando resultado…" : "Conferir respostas"}</button>{result !== null && <button className="button-secondary" type="button" disabled={pending} onClick={() => { setAnswers({}); setResult(null); setError(""); setSaved(false); }}>Refazer quiz</button>}</div>
    {result !== null && <p className={result >= 50 ? "info-banner" : "form-error"} role="status">{result}% de acertos. {preview ? "Demonstração: resultado local, sem salvar conclusão." : result < 50 ? "Releia o módulo e tente de novo." : saved ? "Conclusão salva com sucesso." : "A conclusão ainda não foi salva."}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}
