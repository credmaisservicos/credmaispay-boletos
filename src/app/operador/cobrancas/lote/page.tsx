import Link from "next/link";
import { Download, FileCheck2, FileSpreadsheet, ReceiptText } from "lucide-react";
import { BatchImport } from "@/components/operator/batch-import";
import { CountUp } from "@/components/operator/count-up";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { formatCents } from "@/lib/ui/labels";
import "./lote.css";

type Kind = "boletos" | "baixas";
const KINDS: Record<Kind, { title: string; icon: typeof ReceiptText; when: string; columns: string; template: string }> = {
  boletos: { title: "Registrar boletos", icon: ReceiptText, when: "Para parcelas sem boleto (emissão pendente ou com falha).", columns: "link_boleto e, se tiver, linha_digitavel", template: "Modelo com as parcelas sem boleto" },
  baixas: { title: "Dar baixa em pagamentos", icon: FileCheck2, when: "Para parcelas pagas fora do Asaas.", columns: "data_pagamento (dd/mm/aaaa) e, se diferente da parcela, valor_recebido", template: "Modelo com as parcelas em aberto" },
};

/** Batch boletos and write-offs from a spreadsheet (manual fallback: the carnet is issued automatically after contract acceptance). */
export default async function OperatorBatchPage({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
  const { client, membership } = await requireOperator();
  const canFinance = operatorCan(membership.operator_role ?? "admin", "finance");
  const params = await searchParams;
  const { data: summaryRows } = await client.rpc("billing_summary", { p_store_id: null });
  const summary = new Map(((summaryRows ?? []) as { bucket: string; installment_count: number; amount_cents: number }[]).map((row) => [row.bucket, { count: Number(row.installment_count), cents: Number(row.amount_cents) }]));
  const noBoleto = summary.get("no_boleto"), open = summary.get("open"), overdue = summary.get("overdue");
  const kind: Kind = params.tipo === "baixas" || params.tipo === "boletos" ? params.tipo : (noBoleto?.count ?? 0) > 0 || !summaryRows ? "boletos" : "baixas";
  const task = KINDS[kind];
  const steps = [
    { title: "Escolha o que fazer", body: <nav className="lt-choice" aria-label="Tipo de planilha">{(Object.keys(KINDS) as Kind[]).map((key) => { const Icon = KINDS[key].icon; return <Link key={key} href={`/operador/cobrancas/lote?tipo=${key}`} aria-current={key === kind ? "page" : undefined}><Icon size={18} aria-hidden="true" /><span><strong>{KINDS[key].title}</strong><small>{KINDS[key].when}</small></span></Link>; })}</nav> },
    { title: "Baixe o modelo já preenchido", body: <><p>O modelo traz as parcelas que precisam deste ajuste, com o id de cada uma.</p><a className="ob-btn" href={`/operador/cobrancas/lote/modelo?tipo=${kind}`}><Download size={14} aria-hidden="true" /> {task.template}</a></> },
    { title: "Complete as colunas na planilha", body: <p>Preencha <strong>{task.columns}</strong>. Também vale <strong>protocolo</strong> + <strong>parcela</strong> no lugar de <strong>id_parcela</strong>. Separador ; ou , (o Excel em português salva com ;).</p> },
    { title: "Envie o arquivo e confira a prévia", body: canFinance ? <BatchImport kind={kind} /> : <p className="ob-quiet">Só o financeiro ou um administrador aplica planilhas. Você pode baixar o modelo e entregar ao responsável.</p> },
  ];
  return <div className="page-content ob-page lt-page">
    <header className="ob-hello">
      <div><p>Planilha para quando algo precisa ser feito em muitas parcelas de uma vez. Você vê a prévia antes de aplicar e o resultado de cada linha.</p><h1>Cobrança em lote</h1></div>
      <div className="ob-acts"><Link className="ob-btn" href="/operador/cobrancas">Cobranças</Link></div>
    </header>
    <div className="lt-layout">
      <ol className="lt-steps">{steps.map((step, index) => <li key={step.title} className="ob-card">
        <div className="lt-step-head"><b aria-hidden="true">{index + 1}</b><h2>{step.title}</h2></div>
        <div className="lt-step-body">{step.body}</div>
      </li>)}</ol>
      <aside className="lt-side" aria-label="Resumo">
        <section className="ob-card ob-dark">
          <div className="ob-head"><div><h2>{task.title}</h2><p>{task.when}</p></div></div>
          <strong className="ob-big"><CountUp value={kind === "boletos" ? noBoleto?.count ?? 0 : open?.count ?? 0} /></strong>
          <p className="ob-label">{kind === "boletos" ? "parcela(s) sem boleto agora" : "parcela(s) em aberto"}{kind === "baixas" && overdue ? ` · ${overdue.count} vencida(s) (${formatCents(overdue.cents)})` : ""}</p>
          {kind === "boletos" && !(noBoleto?.count) && summaryRows && <p className="ob-quiet">Todas as parcelas em aberto têm boleto. O carnê é emitido sozinho depois do aceite do contrato.</p>}
        </section>
        <section className="ob-card">
          <div className="ob-head"><div><h2><FileSpreadsheet size={15} className="mr-1 inline" aria-hidden="true" />Regras do arquivo</h2></div></div>
          <ul className="lt-rules"><li>Máximo de 500 linhas por arquivo.</li><li>Datas no formato dd/mm/aaaa.</li><li>Cada linha mostra o resultado depois de aplicada: o que falhar não impede as outras.</li><li>Baixa em lote não pode passar da parcela com multa e juros da data.</li></ul>
        </section>
      </aside>
    </div>
  </div>;
}
