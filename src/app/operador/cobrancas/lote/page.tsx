import { Download, FileCheck2, FileSpreadsheet, ReceiptText } from "lucide-react";
import { BatchImport } from "@/components/operator/batch-import";
import { requireOperator } from "@/lib/operator/context";

const STEPS = ["Baixe o modelo já preenchido com as parcelas", "Complete as colunas na planilha", "Envie o arquivo e confira a prévia", "Aplique: cada linha mostra o resultado"];

/** Batch boletos and write-offs from a spreadsheet (manual fallback: the carnet is issued automatically after contract acceptance). */
export default async function OperatorBatchPage() {
  await requireOperator();
  const task = (kind: "boletos" | "baixas") => <section className="batch-task panel" aria-labelledby={`batch-${kind}`}>
    <div className="batch-task-head"><span className="batch-icon">{kind === "boletos" ? <ReceiptText size={20} aria-hidden="true" /> : <FileCheck2 size={20} aria-hidden="true" />}</span>
      <div><h2 id={`batch-${kind}`}>{kind === "boletos" ? "Registrar boletos" : "Dar baixa em pagamentos"}</h2>
        <p>{kind === "boletos" ? <>Para parcelas sem boleto (emissão pendente ou com falha). Preencha <strong>link_boleto</strong> e, se tiver, <strong>linha_digitavel</strong>.</> : <>Para parcelas pagas fora do Asaas. Preencha <strong>data_pagamento</strong> (dd/mm/aaaa) e, se diferente da parcela, <strong>valor_recebido</strong>.</>}</p></div></div>
    <ol className="batch-steps">{STEPS.map((step, index) => <li key={step}><b>{index + 1}</b><span>{step}</span></li>)}</ol>
    <a className="button-secondary" href={`/operador/cobrancas/lote/modelo?tipo=${kind}`}><Download size={14} /> {kind === "boletos" ? "Modelo com as parcelas sem boleto" : "Modelo com as parcelas em aberto"}</a>
    <BatchImport kind={kind} />
  </section>;
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Cobrança e financeiro</p><h1>Cobrança em lote</h1><p>Planilha para quando algo precisa ser feito em muitas parcelas de uma vez. Você vê a prévia antes de aplicar e o resultado de cada linha.</p></div></div>
    <div className="batch-grid">{task("boletos")}{task("baixas")}</div>
    <section className="panel batch-rules"><div className="batch-task-head"><span className="batch-icon"><FileSpreadsheet size={20} aria-hidden="true" /></span><div><h2>Regras do arquivo</h2></div></div>
    <p>Também aceita colunas <strong>protocolo</strong> + <strong>parcela</strong> no lugar de <strong>id_parcela</strong>. Separador ; ou , (Excel em português salva com ;). Máximo de 500 linhas por arquivo.</p>
    </section>
  </div>;
}
