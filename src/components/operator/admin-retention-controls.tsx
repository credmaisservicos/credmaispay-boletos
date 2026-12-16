"use client";

import { useActionState, useEffect, useRef, type ReactNode } from "react";
import { manageDocumentRetention } from "@/app/actions/document-retention";
import type { FinancialState } from "@/app/actions/financial-management";
import type { RetentionSnapshot } from "@/lib/retention/types";
import { formatDateTime } from "@/lib/ui/labels";
import { AdminAlert, AdminEmpty, AdminPanel, AdminTable } from "@/components/operator/admin-ui";

function RetentionForm({ mode, version, label, warning, confirmLabel, children, defaults = {} }: { mode: "configure" | "approve"; version: number; label: string; warning: string; confirmLabel: string; children?: ReactNode; defaults?: Record<string, string> }) {
  const ref = useRef<HTMLFormElement>(null);
  const submitted = useRef<FormData | null>(null);
  const [state, submit, pending] = useActionState(async (previous: FinancialState, data: FormData) => {
    submitted.current = data;
    return manageDocumentRetention(previous, data);
  }, {});
  useEffect(() => {
    if (pending || !state.error || !submitted.current || !ref.current) return;
    for (const [name, value] of submitted.current.entries()) {
      const field = ref.current.elements.namedItem(name);
      if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement) || typeof value !== "string") continue;
      if (field instanceof HTMLInputElement && field.type === "checkbox") field.checked = true;
      else field.value = value;
    }
  }, [pending, state]);
  return <form ref={ref} action={submit} className="a2-retention-form">
    <input type="hidden" name="mode" value={mode} /><input type="hidden" name="version" value={version} />
    {Object.entries(defaults).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
    <p className="a2-description">{warning}</p>
    {children}
    <label className="a2-field">Motivo da alteração<input name="reason" required minLength={3} maxLength={300} disabled={pending} /></label>
    <label className="a2-check-row"><input type="checkbox" name="confirm" value="yes" required disabled={pending} /><span><strong>{confirmLabel}</strong></span></label>
    {state.error && <AdminAlert tone="danger">{state.error}</AdminAlert>}
    {state.success && <AdminAlert tone="success">{state.success}</AdminAlert>}
    <button className="a2-button is-primary" type="submit" disabled={pending || Boolean(state.success)}>{pending ? "Salvando…" : label}</button>
  </form>;
}

const JOB_STATUS: Record<string, string> = { queued: "Na fila", removing: "Remoção em conferência", done: "Removido", skipped: "Preservado: política ou caso mudou" };

export function AdminRetentionControls({ snapshot }: { snapshot: RetentionSnapshot }) {
  const { policy, items, jobs } = snapshot;
  return <div className="a2-retention-grid">
    <AdminPanel title="Prazos de retenção" description="Prazo vazio preserva os arquivos da categoria. Configurar prazos não autoriza remoções.">
      <RetentionForm mode="configure" version={policy.version} label="Salvar prazos" warning="Os prazos contam da última atividade ou do encerramento, o que ocorrer depois. Documentos de vendas também respeitam o prazo mínimo definido na LGPD." confirmLabel="Confirmo que esses prazos foram definidos pelo responsável pela operação." defaults={{}}>
        <div className="a2-rate-fields">{[["attachment_days", "Anexos de atendimentos encerrados", policy.attachment_days], ["document_days", "Documentos de vendas encerradas", policy.document_days], ["approval_days", "Aprovações expiradas sem venda", policy.expired_approval_days], ["rejected_days", "Propostas recusadas ou canceladas", policy.rejected_days]].map(([name, label, value]) => <label className="a2-field" key={String(name)}>{String(label)}<input type="number" name={String(name)} min={1} max={36500} step={1} defaultValue={value == null ? "" : String(value)} placeholder="Não definido" /></label>)}</div>
      </RetentionForm>
      <p className="a2-helptext">Contratos assinados e recibos ficam fora desta política. A rotina anterior de 90 dias para propostas recusadas está pausada.</p>
    </AdminPanel>
    <AdminPanel title="Arquivos elegíveis" description={`${Number(snapshot.eligible_count)} arquivo(s) elegível(is); a lista mostra até 100. Casos ativos, dívidas, contratos pendentes, contestações e pedidos LGPD abertos ficam protegidos.`}>
      {!items.length ? <AdminEmpty title="Nenhum arquivo elegível" description="Sem prazo definido, os arquivos da categoria são preservados." /> : <RetentionForm mode="approve" version={policy.version} label="Autorizar remoção do lote" warning="Selecione de 1 a 25 arquivos. A remoção é permanente e pode começar na próxima rotina. Metadados, versões e conversas permanecem preservados." confirmLabel="Conferi os arquivos e autorizo a remoção permanente do Storage.">
        <div className="a2-retention-items">{items.map((item) => <label key={`${item.kind}-${item.target_id}`} className="a2-check-row"><input type="checkbox" name="keys" value={`${item.kind}:${item.target_id}`} /><span><strong>{item.label}</strong><small>{item.kind === "document" ? "Documento de crédito" : "Anexo de atendimento"} · Elegível desde {formatDateTime(item.eligible_at)}</small></span></label>)}</div>
      </RetentionForm>}
    </AdminPanel>
    <AdminPanel title="Remoções autorizadas" description="A rotina só conclui depois de confirmar a ausência do arquivo no Storage.">
      {!jobs.length ? <AdminEmpty title="Nenhum lote autorizado" /> : <AdminTable label="Últimas remoções autorizadas"><thead><tr><th>Autorização</th><th>Tipo</th><th>Status</th><th>Motivo</th></tr></thead><tbody>{jobs.map((job) => <tr key={job.id}><td>{formatDateTime(job.created_at)}{job.finished_at && <small>Concluído: {formatDateTime(job.finished_at)}</small>}</td><td>{job.kind === "document" ? "Documento" : "Anexo"}</td><td>{JOB_STATUS[job.status]}{job.last_error && <small>{job.status === "removing" ? "Ausência ainda não confirmada; o caso permanece protegido." : "Nenhuma remoção iniciada."}</small>}<small>{job.attempts} tentativa(s)</small></td><td>{job.reason}</td></tr>)}</tbody></AdminTable>}
    </AdminPanel>
  </div>;
}
