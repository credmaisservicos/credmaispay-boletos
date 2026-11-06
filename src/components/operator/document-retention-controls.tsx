import { manageDocumentRetention } from "@/app/actions/document-retention";
import { FinancialForm } from "@/components/billing/financial-form";
import type { RetentionSnapshot } from "@/lib/retention/types";
import { formatDateTime } from "@/lib/ui/labels";

const statuses = { queued: "Aguardando rotina", removing: "Remoção em conferência", done: "Arquivo removido", skipped: "Preservado: caso ou política mudou" };

export function DocumentRetentionControls({ snapshot }: { snapshot: RetentionSnapshot }) {
  const { policy, items, jobs } = snapshot;
  return <>
    <section className="detail-card is-wide">
      <h2>Política de retenção</h2><p>A seleção automática está desligada. Prazo vazio preserva os arquivos daquela categoria. Definir um prazo não autoriza remoções: revise a prévia e aprove um lote.</p>
      <FinancialForm key={policy.version} action={manageDocumentRetention} hidden={{ mode: "configure", version: String(policy.version) }} label="Configurar prazos"
        warning="Use somente os prazos aprovados para a operação. Eles contam da última atividade ou do encerramento, o que ocorrer depois. Documentos de vendas respeitam também o piso da configuração LGPD."
        confirmLabel="Confirmo que estes prazos foram definidos pelo responsável pela operação">
        <label>Anexos de atendimentos encerrados (dias)<input type="number" name="attachment_days" min={1} max={36500} step={1} defaultValue={policy.attachment_days ?? ""} placeholder="Não definido" /></label>
        <label>Documentos de vendas encerradas (dias)<input type="number" name="document_days" min={1} max={36500} step={1} defaultValue={policy.document_days ?? ""} placeholder="Não definido" /></label>
        <label>Aprovações expiradas sem venda (dias)<input type="number" name="approval_days" min={1} max={36500} step={1} defaultValue={policy.expired_approval_days ?? ""} placeholder="Não definido" /></label>
        <label>Propostas recusadas ou canceladas (dias)<input type="number" name="rejected_days" min={1} max={36500} step={1} defaultValue={policy.rejected_days ?? ""} placeholder="Não definido" /></label>
      </FinancialForm>
      <p className="form-microcopy">A rotina anterior de 90 dias para propostas recusadas/canceladas está pausada. Esse prazo pode ser configurado pelo administrador, com remoção por lote aprovado. Contratos assinados e recibos estão fora desta política.</p>
    </section>
    <section className="detail-card is-wide">
      <h2>Prévia de arquivos elegíveis</h2><p>{Number(snapshot.eligible_count)} arquivo(s) elegível(is), com até 100 nesta página. Casos ativos, dívidas, contratos pendentes, contestações e pedidos LGPD abertos ficam protegidos. A elegibilidade será conferida novamente antes da remoção.</p>
      {!items.length ? <p className="empty-state">Nenhum arquivo elegível. Sem prazo definido, a categoria é preservada.</p> : <FinancialForm key={`batch-${policy.version}-${items.map((item) => item.target_id).join("-")}`} action={manageDocumentRetention}
        hidden={{ mode: "approve", version: String(policy.version) }} label="Aprovar lote de remoção"
        warning="Selecione de 1 a 25 arquivos. A remoção do conteúdo é permanente e pode começar na próxima execução da rotina. Metadados, versões e conversas ficam preservados. Alterar a política depois não desfaz uma remoção já iniciada."
        confirmLabel="Conferi os arquivos e autorizo sua remoção permanente do Storage">
        {items.map((item) => <label key={`${item.kind}-${item.target_id}`} className="cancel-confirm"><input type="checkbox" name="keys" value={`${item.kind}:${item.target_id}`} /><span><strong className="block">{item.label}</strong><small>{item.kind === "document" ? "Documento de crédito" : "Anexo do atendimento"} · Elegível desde {formatDateTime(item.eligible_at)}</small></span></label>)}
      </FinancialForm>}
    </section>
    <section className="detail-card is-wide">
      <h2>Últimas remoções autorizadas</h2><p>Até 100 registros recentes. A rotina confirma a ausência no Storage antes de marcar o arquivo como removido. Resultado desconhecido mantém o caso protegido e é retomado com a mesma identidade de arquivo.</p>
      {!jobs.length ? <p className="empty-state">Nenhum lote autorizado.</p> : <div className="overflow-x-auto"><table className="data-table"><thead><tr><th>Autorização</th><th>Tipo</th><th>Situação</th><th>Motivo</th></tr></thead><tbody>{jobs.map((job) => <tr key={job.id}><td>{formatDateTime(job.created_at)}{job.finished_at && <small>Concluído: {formatDateTime(job.finished_at)}</small>}</td><td>{job.kind === "document" ? "Documento" : "Anexo"}</td><td>{statuses[job.status]}{job.last_error && <small>{job.status === "removing" ? "Ausência ainda não comprovada; o caso permanece protegido." : "Elegibilidade alterada; nenhuma remoção iniciada."}</small>}<small>{job.attempts} tentativa(s)</small></td><td>{job.reason}</td></tr>)}</tbody></table></div>}
    </section>
  </>;
}
