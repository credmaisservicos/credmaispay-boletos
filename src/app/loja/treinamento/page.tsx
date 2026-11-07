import { CheckCircle2, GraduationCap } from "lucide-react";
import { requireStore } from "@/lib/store/context";
import { TrainingQuiz } from "./training-quiz";
import Link from "next/link";
import { ErrorNote } from "@/components/ui";
import { isPreviewMode } from "@/lib/preview/client";
import { formatDateTime } from "@/lib/ui/labels";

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
  return <div className="page-content store-list-page store-complete store-training">
    <div className="page-heading"><div><p className="eyebrow">Equipe</p><h1>Treinamento</h1><p>Três módulos rápidos para vender melhor no crediário. Responda o quiz de cada um para concluir.</p></div></div>
    {error ? <ErrorNote retry>Não foi possível conferir seu progresso. Tente novamente antes de salvar uma conclusão.</ErrorNote> : <section className="detail-card complete-card"><h2>Seu progresso</h2><p>{completed} de {MODULES.length} módulos concluídos.</p><progress aria-label="Módulos concluídos" value={completed} max={MODULES.length} /></section>}
    {preview && <p className="info-banner">Demonstração: você pode responder, mas nenhuma conclusão será gravada.</p>}
    <nav className="inline-actions" aria-label="Módulos de treinamento">{MODULES.map(module => <Link className="button-secondary" key={module.id} href={`#modulo-${module.id}`}>{module.title}</Link>)}<Link className="button-secondary" href="/loja/ajuda">Como funciona</Link></nav>
    <div className="complete-card-list">{MODULES.map((module) => <section key={module.id} className="detail-card complete-card" id={`modulo-${module.id}`}>
      <div className="form-panel-heading"><span className="form-step">{done.has(module.id) ? <CheckCircle2 size={15} /> : <GraduationCap size={15} />}</span><div><h2>{module.title}</h2><p>{done.has(module.id) ? `Concluído · acertos ${done.get(module.id)!.score ?? 0}%` : "Leia e responda o quiz."}</p></div></div>
      <ul className="news-list">{module.lessons.map((lesson) => <li key={lesson}>{lesson}</li>)}</ul>
      {!error && done.has(module.id) && <p className="form-microcopy">Conclusão registrada em {formatDateTime(done.get(module.id)!.completed_at)}. Você pode refazer para revisar o conteúdo.</p>}
      <TrainingQuiz module={module.id} preview={preview} disabled={Boolean(error)} />
    </section>)}</div>
  </div>;
}
