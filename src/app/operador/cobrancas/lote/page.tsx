import { Download } from "lucide-react";
import { BillingTabs } from "@/components/billing/billing-tabs";
import { BatchImport } from "@/components/operator/batch-import";
import { requireOperator } from "@/lib/operator/context";

/** Batch boletos and write-offs from a spreadsheet (until the bank integration does it automatically). */
export default async function OperatorBatchPage() {
  await requireOperator();
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Cobranças</p><h1>Boletos e baixas em lote</h1><p>Baixe o modelo, preencha na planilha e envie. Você vê a prévia antes de aplicar e o resultado de cada linha.</p></div></div>
    <BillingTabs active="lote" />
    <div className="settings-columns">
      <div>
        <div className="panel-header !px-0"><div><h2>1. Registrar boletos</h2><p>Parcelas sem boleto. Preencha <strong>link_boleto</strong> (https://) e, se tiver, <strong>linha_digitavel</strong>.</p></div></div>
        <a className="button-secondary mb-3" href="/operador/cobrancas/lote/modelo?tipo=boletos"><Download size={14} /> Modelo com as parcelas sem boleto</a>
        <BatchImport kind="boletos" />
      </div>
      <div>
        <div className="panel-header !px-0"><div><h2>2. Dar baixa em pagamentos</h2><p>Parcelas em aberto. Preencha <strong>data_pagamento</strong> (dd/mm/aaaa) e, se diferente da parcela, <strong>valor_recebido</strong>.</p></div></div>
        <a className="button-secondary mb-3" href="/operador/cobrancas/lote/modelo?tipo=baixas"><Download size={14} /> Modelo com as parcelas em aberto</a>
        <BatchImport kind="baixas" />
      </div>
    </div>
    <p className="page-footnote">Também aceita colunas <strong>protocolo</strong> + <strong>parcela</strong> no lugar de <strong>id_parcela</strong>. Separador ; ou , (Excel em português salva com ;). Máximo de 500 linhas por arquivo.</p>
  </div>;
}
