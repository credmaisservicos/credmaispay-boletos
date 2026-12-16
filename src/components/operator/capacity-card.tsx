import type { SupabaseClient } from "@supabase/supabase-js";
import { Calculator } from "lucide-react";
import { adjustCapacity } from "@/app/actions/capacity";
import { analyzeCapacity, reviewGroups, CADENCE_TEXT, CAPACITY_POLICY, CAPACITY_POLICY_TEXT, EXPENSE_CATEGORIES, FLAG_TEXT, type Group } from "@/lib/capacity/analyze";
import { loadCapacity } from "@/lib/capacity/load";
import { contractIdentityCaptureEnabled } from "@/lib/identity/contract-capture";
import { isPreviewMode } from "@/lib/preview/client";
import { formatCents, formatDateTime, formatMonth } from "@/lib/ui/labels";
import { IdentityHistory } from "./identity-history";

const NOTICES: Record<string, [string, boolean]> = {
  ok: ["Ajuste registrado com a justificativa.", false],
  invalido: ["Confira os campos do ajuste (justificativa de 3 a 300 caracteres).", true],
  valor: ["Informe um valor mensal válido.", true],
  falha: ["Não foi possível registrar o ajuste.", true],
};
const STATUS: Record<string, [string, string]> = {
  ready: ["Análise completa", "status-approved"],
  partial: ["Análise parcial", "status-pending"],
  incomplete: ["Análise incompleta", "status-declined"],
};
const RUN_STATUS: Record<string, string> = { processing: "lendo", done: "lido", unavailable: "não lido", failed: "falhou" };
const SOURCE_LABEL: Record<string, string> = { pdf_text: "texto do PDF", ocr: "OCR local: confira os valores no documento", vision: "leitura da imagem" };
const OCR_ERROR_LABEL: Record<string, string> = { ilegivel: "texto ilegível", ocupado: "serviço ocupado", indisponivel: "serviço indisponível", tempo_esgotado: "tempo esgotado", recusado: "arquivo recusado", resposta_invalida: "resposta inválida" };
const SPEND_LABELS = [["reserved_cents", "reservado"], ["confirmed_cents", "confirmado"], ["uncertain_cents", "incerto (pode ter sido cobrado)"]] as const;

const cadenceNote = (group: Group) => group.cadence === "none" ? "avulso" : `recorrência ${CADENCE_TEXT[group.cadence]}`;

function AdjustForm({ applicationId, back, target, group, children, button }: { applicationId: string; back: string; target: string; group?: string; children: React.ReactNode; button: string }) {
  return <form action={adjustCapacity} className="boleto-form">
    <input type="hidden" name="application_id" value={applicationId} />
    <input type="hidden" name="back" value={back} />
    <input type="hidden" name="target_type" value={target} />
    {group && <input type="hidden" name="target_key" value={group} />}
    {children}
    <label className="form-field"><span>Justificativa</span><input name="reason" required minLength={3} maxLength={300} placeholder="Ex.: holerite conferido" /></label>
    <button className="button-secondary !min-h-9" type="submit">{button}</button>
  </form>;
}

/**
 * Payment capacity for the analyst: income, all expenses, surplus and the suggested cap (30% of the surplus), traced to
 * the statements. Evidence and doubts are shown; nothing here approves, refuses or blocks the proposal.
 */
export async function CapacityCard({ client, applicationId, back, canCredit, notice }: { client: SupabaseClient; applicationId: string; back: "analise" | "detalhe"; canCredit: boolean; notice?: string }) {
  // Preview (sample data) has no statements or budget records to analyse.
  if (await isPreviewMode()) return null;
  const [loaded, { data: spend }, { data: identity, error: identityError }, { data: identityArtifacts, error: identityArtifactsError }] = await Promise.all([
    loadCapacity(client, applicationId),
    client.rpc("application_external_spend", { p_application_id: applicationId }),
    canCredit ? client.from("application_identity_checks").select("id, status, created_at, finished_at, attempts, unavailable_attempts, result").eq("application_id", applicationId).order("created_at", { ascending: false }).order("id", { ascending: false }) : { data: null, error: null },
    canCredit ? client.from("application_identity_artifacts").select("id, check_id, attempt, artifact").eq("application_id", applicationId).order("created_at", { ascending: false }) : { data: null, error: null },
  ]);
  if (!loaded) return null;
  const result = analyzeCapacity(loaded.input);
  const [statusLabel, tone] = STATUS[result.status];
  const message = notice ? NOTICES[notice] ?? null : null;
  const documents = new Map(loaded.runs.map((run, index) => [run.documentId, `Extrato ${run.months.map(formatMonth).join(", ") || index + 1}`]));
  const watched = reviewGroups(result.groups);
  const spendTotal = spend ? SPEND_LABELS.reduce((sum, [key]) => sum + Number((spend as Record<string, number>)[key] ?? 0), 0) : 0;
  const limit = Number((spend as Record<string, number> | null)?.limit_cents ?? 1000);
  let scheduleMessage: string | null = null;
  if (result.schedule?.withinCap === null) {
    scheduleMessage = result.status === "incomplete"
      ? "Faltam dados de renda para comparar a proposta com um teto. A decisão continua sendo sua."
      : "A análise está parcial; complete a conferência dos dados pendentes antes de comparar a proposta com um teto. A decisão continua sendo sua.";
  } else if (result.schedule) {
    scheduleMessage = result.schedule.withinCap
      ? "Cabe no teto sugerido em todos os meses."
      : `Passa do teto sugerido${result.schedule.maxInstallmentCents !== null ? `; a parcela que cabe seria de até ${formatCents(result.schedule.maxInstallmentCents)}` : ""}. A decisão continua sendo sua.`;
  }

  return <section className="detail-card insights-card" id="capacidade">
    <div className="form-panel-heading"><span className="form-step"><Calculator size={15} /></span><div><h2>Capacidade de pagamento</h2><p>Renda menos todas as despesas e compromissos; a parcela sugerida é de até 30% da sobra. Sugestão: a decisão é sua.</p></div></div>
    {message && <p className={message[1] ? "form-error" : "info-banner"} role="status">{message[0]}</p>}
    <p><span className={`status-pill ${tone}`}>{statusLabel}</span> <span className="status-explainer">Política {CAPACITY_POLICY.version}</span></p>

    <dl className="capacity-summary">
      <div><dt>Renda mensal{result.incomeSource ? ` (${result.incomeSource})` : ""}</dt><dd>{result.incomeCents === null ? "Não comprovada" : formatCents(result.incomeCents)}</dd></div>
      <div><dt>Despesas e compromissos</dt><dd>{formatCents(result.expensesCents)}</dd></div>
      <div><dt>Sobra</dt><dd>{result.surplusCents === null ? "—" : formatCents(result.surplusCents)}</dd></div>
      <div><dt>{result.status === "ready" ? "Parcela mensal máxima sugerida" : "Estimativa provisória de parcela máxima"}</dt><dd><strong>{result.capCents === null ? "Sem teto: faltam dados" : formatCents(result.capCents)}</strong></dd></div>
    </dl>
    {result.declaredIncomeCents !== null && <p className="status-explainer">Renda declarada pela loja: {formatCents(result.declaredIncomeCents)}. Renda fixa lida: {formatCents(result.fixedIncomeCents)}; variável (menor mês): {formatCents(result.variableIncomeCents)}.</p>}
    {result.pendingReasons.length > 0 && <ul className="insight-list">{result.pendingReasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>}

    {result.schedule && loaded.input.proposal && <div className="mt-2">
      <h3 className="insights-title">Proposta no calendário real</h3>
      <p>{loaded.input.proposal.count}× de {formatCents(loaded.input.proposal.installmentCents)} ({loaded.input.proposal.frequency === "monthly" ? "mensal" : loaded.input.proposal.frequency === "weekly" ? "semanal" : "quinzenal"}) · equivale a {formatCents(result.schedule.monthlyEquivalentCents)} por mês · mês mais carregado ({formatMonth(`${result.schedule.maxMonth}-01`)}): {formatCents(result.schedule.maxMonthCents)}.</p>
      <p className={result.schedule.withinCap === false ? "form-error" : "info-banner"} role="status">{scheduleMessage}</p>
    </div>}

    {result.categories.length > 0 && <details className="capacity-more"><summary>Despesas por categoria ({result.categories.length})</summary><div className="mt-2 overflow-x-auto">
      <table className="data-table"><thead><tr><th>Categoria</th><th>Extratos</th><th>Declarado</th><th>Usado</th></tr></thead><tbody>
        {result.categories.map((row) => <tr key={row.category}><td>{EXPENSE_CATEGORIES[row.category]}</td><td>{formatCents(row.statementCents)}</td><td>{formatCents(row.declaredCents)}</td><td>{formatCents(row.usedCents)} <small>({row.source})</small></td></tr>)}
        {result.extraCents > 0 && <tr><td>Ajustes manuais do analista</td><td>—</td><td>—</td><td>{formatCents(result.extraCents)}</td></tr>}
        {result.internalMonthlyCents > 0 && <tr><td>Parcelas ativas na CredMaisPay</td><td>—</td><td>—</td><td>{formatCents(result.internalMonthlyCents)}</td></tr>}
      </tbody></table></div></details>}

    {result.perMonth.length > 0 && <details className="capacity-more"><summary>Valores por mês ({result.perMonth.length})</summary><div className="mt-2 overflow-x-auto">
      <table className="data-table"><thead><tr><th>Mês</th><th>Entradas consideradas</th><th>Saídas consideradas</th></tr></thead><tbody>
        {result.perMonth.map((row) => <tr key={row.month}><td>{formatMonth(`${row.month}-01`)}</td><td>{formatCents(row.incomeCents)}</td><td>{formatCents(row.expenseCents)}</td></tr>)}
      </tbody></table></div></details>}

    {watched.length > 0 && <section className="capacity-review" aria-labelledby="capacity-review-title"><div className="capacity-review-heading"><h3 id="capacity-review-title">Lançamentos para conferir</h3><span>{watched.length}</span></div>
      <ul className="capacity-watch-list">{watched.map((group) => <li key={group.key}>
        <details className="capacity-watch-item">
          <summary>
            <span className="capacity-watch-name">{group.label}</span>
            <span className="capacity-watch-total">{formatCents(group.totalCents)}</span>
            <span className="capacity-watch-meta">{group.count} {group.count === 1 ? "lançamento" : "lançamentos"} · {group.direction === "in" ? "entrada" : "saída"} · {group.treatment === "excluded" ? "ignorado" : group.treatment === "income" ? "renda" : "despesa"}</span>
            <span className="capacity-watch-expand">Detalhes e evidências</span>
          </summary>
          <div className="capacity-watch-details">
            <p>{formatCents(group.monthlyAvgCents)}/mês · {cadenceNote(group)}{group.category ? ` · ${EXPENSE_CATEGORIES[group.category]}` : ""}</p>
            {group.flags.length > 0 && <ul className="capacity-watch-flags">{group.flags.map((flag) => <li key={flag} className="finding-tag" title={FLAG_TEXT[flag]}>{FLAG_TEXT[flag]}</li>)}</ul>}
            <p className="capacity-watch-evidence"><strong>Evidências</strong> · {group.evidence.map((item) => `${documents.get(item.documentId) ?? "extrato"}${item.page ? `, p. ${item.page}` : ""}, ${item.occurredOn.split("-").reverse().join("/")}, ${formatCents(item.amountCents)}`).join(" · ")}</p>
          </div>
        </details>
        {canCredit && <details className="cancel-details capacity-watch-correction"><summary className="disclosure-button">Corrigir</summary>
          <AdjustForm applicationId={applicationId} back={back} target="group" group={group.label} button="Registrar ajuste">
            <label className="form-field"><span>Tratar como</span><select name="category" defaultValue="exclude">
              <option value="exclude">Ignorar (não é despesa nem renda)</option><option value="income">Contar como renda</option><option value="auto">Voltar à classificação automática</option>
              {Object.entries(EXPENSE_CATEGORIES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select></label>
          </AdjustForm></details>}
      </li>)}</ul></section>}

    <details className="capacity-more"><summary>Leitura dos extratos ({loaded.runs.length})</summary>
      {loaded.runs.length === 0 ? <p className="status-explainer">Nenhum extrato lido ainda. A leitura roda em segundo plano depois do envio.</p>
        : <ul className="insight-list">{loaded.runs.map((run) => <li key={run.documentId}>{documents.get(run.documentId)}: {RUN_STATUS[run.status] ?? run.status}{run.status === "done" ? ` · ${run.lineCount} lançamentos${run.truncated ? " (cortado por tamanho)" : ""} · ${SOURCE_LABEL[run.source ?? ""] ?? "leitura da imagem"}${run.ocrError && run.ocrError !== "nao_configurado" ? ` (OCR local não usado: ${OCR_ERROR_LABEL[run.ocrError] ?? run.ocrError})` : ""}` : ""}{run.summary ? ` · ${run.summary}` : ""}</li>)}</ul>}
    </details>

    {canCredit && <details className="capacity-more"><summary>Ajustes da análise{loaded.adjustments.length ? ` (${loaded.adjustments.length} registrados)` : ""}</summary>
      <details className="cancel-details"><summary className="disclosure-button">Definir renda mensal</summary>
        <AdjustForm applicationId={applicationId} back={back} target="income" button="Registrar renda">
          <input type="hidden" name="category" value="income" />
          <label className="form-field"><span>Renda mensal (R$)</span><input name="monthly" inputMode="decimal" required placeholder="5000,00" /></label>
        </AdjustForm></details>
      <details className="cancel-details"><summary className="disclosure-button">Incluir despesa mensal fora dos extratos</summary>
        <AdjustForm applicationId={applicationId} back={back} target="extra" button="Registrar despesa">
          <input type="hidden" name="category" value="outros" />
          <label className="form-field"><span>Nome</span><input name="target_key" required minLength={3} maxLength={60} placeholder="Ex.: pensão paga em espécie" /></label>
          <label className="form-field"><span>Valor mensal (R$)</span><input name="monthly" inputMode="decimal" required /></label>
        </AdjustForm></details>
      {loaded.adjustments.length > 0 && <ul className="insight-list">{loaded.adjustments.slice(-8).reverse().map((item) => <li key={item.id}>{formatDateTime(item.createdAt)} · {item.targetType === "income" ? "renda" : item.targetType === "extra" ? `despesa “${item.targetKey}”` : item.targetKey} → {item.category}{item.monthlyCents !== null ? ` ${formatCents(item.monthlyCents)}` : ""} · {item.reason}</li>)}</ul>}
    </details>}

    <details className="capacity-more"><summary>Como calculamos o teto</summary>
      <ul className="insight-list">{CAPACITY_POLICY_TEXT.map((line) => <li key={line}>{line}</li>)}</ul></details>

    {canCredit && <IdentityHistory checks={identity ?? []} artifacts={identityArtifacts ?? []} unavailable={Boolean(identityError || identityArtifactsError)} reviewEnabled={contractIdentityCaptureEnabled()} />}
    <p className="status-explainer">Serviços externos desta proposta (consulta de crédito + biometria): {formatCents(spendTotal)} de {formatCents(limit)}. {spend ? SPEND_LABELS.map(([key, label]) => `${formatCents(Number((spend as Record<string, number>)[key] ?? 0))} ${label}`).join(" · ") : ""}. A IA é contabilizada à parte.</p>
  </section>;
}
