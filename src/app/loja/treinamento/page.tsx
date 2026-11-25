import "./treinamento.css";
import { CheckCircle2, GraduationCap } from "lucide-react";
import { requireStore } from "@/lib/store/context";
import { TrainingQuiz } from "./training-quiz";
import Link from "next/link";
import type { CSSProperties } from "react";
import { ErrorNote } from "@/components/ui";
import { isPreviewMode } from "@/lib/preview/client";
import { formatDateTime } from "@/lib/ui/labels";
import { StoreCrumb } from "@/components/store/store-crumb";

const MODULES = [
  { id: "ficha", title: "Como montar uma boa ficha", lessons: ["Use os dados exatamente como estão no documento.", "Fotos nítidas, com boa luz e sem cortes: a análise fica mais rápida.", "Extratos dos últimos 3 meses e um comprovante de renda.", "Marque “cliente aguardando” quando ele estiver na loja."] },
  { id: "venda", title: "Concluir a venda e o contrato", lessons: ["A aprovação tem validade: conclua a venda antes de vencer.", "Confirme o código do cliente antes do aceite no balcão.", "Entregue o resumo da venda e mostre o app do cliente.", "A entrada é paga por Pix para a CredMaisPay."] },
  { id: "cobranca", title: "Cobrança e atendimento", lessons: ["Quem cobra é a CredMaisPay: a loja não recebe parcelas no caixa.", "Se o cliente atrasar, oriente a pagar pelo app ou pedir um acordo.", "Nunca envie boletos por conta própria: só os da CredMaisPay valem.", "Dados de clientes são sigilosos (LGPD): não compartilhe."] },
];

/** Short training for the store team, with a quiz per module. */
export default async function TrainingPage() {
  const { client, user, storeId } = await requireStore();
  const [preview, { data, error }] = await Promise.all([isPreviewMode(), client.from("store_training").select("module, score, completed_at").eq("user_id", user.id).eq("store_id", storeId)]);
  const done = new Map((data ?? []).map((row) => [row.module, row]));
  const completed = MODULES.filter(module => done.has(module.id)).length;
  const remaining = MODULES.filter(module => !done.has(module.id));
  const next = remaining[0];
  const orderedModules = [...remaining, ...MODULES.filter(module => done.has(module.id))];
  return <div className="page-content store-list-page store-complete store-training ob-page tr-page">
    <header className="ob-hello om-rise"><div><StoreCrumb parent="Ajuda" href="/loja/ajuda">Trilha da loja</StoreCrumb><h1>Treinamento</h1><p>Três módulos rápidos sobre a ficha, a venda e a cobrança, cada um com um quiz curto.</p></div><div className="ob-acts"><Link className="ob-btn" href="/loja/tutorial">Tutorial</Link></div></header>
    <div className="tr-layout">
    {error ? <ErrorNote retry>Não foi possível conferir seu progresso. Tente novamente antes de salvar uma conclusão.</ErrorNote> : <section className="ob-card tr-track om-rise" aria-label="Seu progresso">
      <div className="ob-ring tr-ring" style={{ "--tr-goal": Math.round(completed / MODULES.length * 100), "--tr-v": Math.round(completed / MODULES.length * 100) } as CSSProperties} aria-hidden><span>{completed}/{MODULES.length}<small>módulos</small></span></div>
      <div className="ob-head"><div><h2>{completed === MODULES.length ? "Treinamento concluído" : "Sua trilha"}</h2><p>{completed === MODULES.length ? "Você concluiu os três módulos." : "Responda o quiz de cada módulo para concluir."}</p></div><b className="tr-count">{completed}/{MODULES.length}</b></div>
      <div className="tr-bar" role="progressbar" aria-valuemin={0} aria-valuemax={MODULES.length} aria-valuenow={completed} aria-label="Módulos concluídos"><i className="om-grow" style={{ width: `${completed / MODULES.length * 100}%` }} /></div>
      <ol className="tr-steps om-stagger">{MODULES.map((module, index) => <li key={module.id} className={done.has(module.id) ? "is-done" : undefined}><a href={`#modulo-${module.id}`}><span aria-hidden>{done.has(module.id) ? <CheckCircle2 size={14} /> : index + 1}</span><strong>{module.title}</strong><small>{done.has(module.id) ? `Concluído · ${done.get(module.id)!.score ?? 0}%` : "A fazer"}</small></a></li>)}</ol>
      {next && <a className="ob-btn is-dark" href={`#modulo-${next.id}`}>Continuar em {next.title}</a>}</section>}
    <div className="tr-modules">
    {preview && <p className="info-banner">Demonstração: você pode responder, mas nenhuma conclusão será gravada.</p>}
    <div className="complete-card-list om-stagger">{orderedModules.map((module) => <section key={module.id} className={`detail-card complete-card${done.has(module.id) ? " is-done" : ""}`} id={`modulo-${module.id}`}>
      <div className="form-panel-heading"><span className="form-step">{done.has(module.id) ? <CheckCircle2 size={15} /> : <GraduationCap size={15} />}</span><div><h2>{module.title}</h2><p>{done.has(module.id) ? `Concluído · acertos ${done.get(module.id)!.score ?? 0}%` : "Leia e responda o quiz."}</p></div></div>
      <ul className="news-list">{module.lessons.map((lesson) => <li key={lesson}>{lesson}</li>)}</ul>
      {!error && done.has(module.id)
        ? <details><summary className="row-subtle-link">Concluído em {formatDateTime(done.get(module.id)!.completed_at)} · refazer o quiz</summary><TrainingQuiz module={module.id} preview={preview} disabled={Boolean(error)} /></details>
        : <TrainingQuiz module={module.id} preview={preview} disabled={Boolean(error)} nextModule={remaining.find(item => item.id !== module.id)} />}
    </section>)}</div>
    </div>
    </div>
  </div>;
}
