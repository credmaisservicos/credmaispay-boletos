import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { adjustCapacity } from "@/app/actions/capacity";
import { AdminAlert, AdminBadge, AdminMetric, AdminMetrics, AdminPanel } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import {
  analyzeCapacity,
  reviewGroups,
  CADENCE_TEXT,
  CAPACITY_POLICY,
  CAPACITY_POLICY_TEXT,
  EXPENSE_CATEGORIES,
  FLAG_TEXT,
  type Group,
} from "@/lib/capacity/analyze";
import { loadCapacity } from "@/lib/capacity/load";
import { isPreviewMode } from "@/lib/preview/client";
import { formatCents, formatDateTime, formatMonth } from "@/lib/ui/labels";

const NOTICES: Record<string, [string, boolean]> = {
  ok: ["Ajuste registrado com a justificativa.", false],
  invalido: ["Confira os campos do ajuste (justificativa de 3 a 300 caracteres).", true],
  valor: ["Informe um valor mensal válido.", true],
  falha: ["Não foi possível registrar o ajuste.", true],
};
const STATUS: Record<string, [string, "success" | "warning" | "danger"]> = {
  ready: ["Análise completa", "success"],
  partial: ["Análise parcial", "warning"],
  incomplete: ["Análise incompleta", "danger"],
};
const RUN_STATUS: Record<string, string> = { processing: "lendo", done: "lido", unavailable: "não lido", failed: "falhou" };
const SOURCE_LABEL: Record<string, string> = {
  pdf_text: "texto do PDF",
  ocr: "OCR local (confira os valores)",
  vision: "leitura da imagem",
};
const OCR_ERROR_LABEL: Record<string, string> = {
  ilegivel: "texto ilegível",
  ocupado: "serviço ocupado",
  indisponivel: "serviço indisponível",
  tempo_esgotado: "tempo esgotado",
  recusado: "arquivo recusado",
  resposta_invalida: "resposta inválida",
};
const SPEND_LABELS = [
  ["reserved_cents", "reservado"],
  ["confirmed_cents", "confirmado"],
  ["uncertain_cents", "incerto (pode ter sido cobrado)"],
] as const;
const cadence = (group: Group) => (group.cadence === "none" ? "avulso" : `recorrência ${CADENCE_TEXT[group.cadence]}`);

export async function OperatorCapacityPanel({
  client,
  applicationId,
  canCredit,
  back,
  notice,
}: {
  client: SupabaseClient;
  applicationId: string;
  canCredit: boolean;
  back: string;
  notice?: string;
}) {
  if (await isPreviewMode()) return null;
  const [loaded, { data: spend }] = await Promise.all([
    loadCapacity(client, applicationId),
    client.rpc("application_external_spend", { p_application_id: applicationId }),
  ]);
  if (!loaded) return null;
  const result = analyzeCapacity(loaded.input);
  const [statusLabel, tone] = STATUS[result.status];
  const documents = new Map(
    loaded.runs.map((run, index) => [run.documentId, `Extrato ${run.months.map(formatMonth).join(", ") || index + 1}`]),
  );
  const watched = reviewGroups(result.groups);
  const spendTotal = spend ? SPEND_LABELS.reduce((sum, [key]) => sum + Number((spend as Record<string, number>)[key] ?? 0), 0) : 0;
  const limit = Number((spend as Record<string, number> | null)?.limit_cents ?? 1000);
  const message = notice ? NOTICES[notice] : null;
  const scheduleMessage =
    result.schedule?.withinCap === null
      ? result.status === "incomplete"
        ? "Faltam dados de renda para comparar com um teto. A decisão continua sendo sua."
        : "A análise está parcial; confira os dados pendentes antes de comparar a proposta com um teto."
      : result.schedule?.withinCap
        ? "Cabe no teto sugerido em todos os meses."
        : result.schedule
          ? `Passa do teto sugerido${result.schedule.maxInstallmentCents !== null ? `; parcela estimada de até ${formatCents(result.schedule.maxInstallmentCents)}` : ""}. A decisão continua sendo sua.`
          : null;

  return (
    <AdminPanel
      title="Capacidade de pagamento"
      description="Estimativa baseada nos extratos e compromissos. É apoio à decisão humana; não aprova, recusa ou bloqueia."
    >
      {message && <AdminAlert tone={message[1] ? "danger" : "success"}>{message[0]}</AdminAlert>}
      <div className="a2-capacity-state">
        <AdminBadge tone={tone}>{statusLabel}</AdminBadge>
        <span>Política {CAPACITY_POLICY.version}</span>
      </div>
      <div className="a2-capacity-metrics">
        <AdminMetrics>
          <AdminMetric
            label={`Renda mensal${result.incomeSource ? ` (${result.incomeSource})` : ""}`}
            value={result.incomeCents === null ? "Não comprovada" : formatCents(result.incomeCents)}
          />
          <AdminMetric label="Despesas e compromissos" value={formatCents(result.expensesCents)} />
          <AdminMetric label="Sobra mensal" value={result.surplusCents === null ? "—" : formatCents(result.surplusCents)} />
          <AdminMetric
            label={result.status === "ready" ? "Parcela máxima sugerida" : "Estimativa provisória da parcela"}
            value={result.capCents === null ? "Sem teto definido" : formatCents(result.capCents)}
          />
        </AdminMetrics>
      </div>
      {result.declaredIncomeCents !== null && (
        <p className="a2-muted-copy">
          Renda declarada: {formatCents(result.declaredIncomeCents)} · renda fixa lida: {formatCents(result.fixedIncomeCents)} · variável
          (menor mês): {formatCents(result.variableIncomeCents)}.
        </p>
      )}
      {result.pendingReasons.length > 0 && (
        <ul className="a2-capacity-reasons">
          {result.pendingReasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}
      {result.schedule && loaded.input.proposal && (
        <section className="a2-capacity-proposal">
          <h3>Proposta no calendário de vencimentos</h3>
          <p>
            {loaded.input.proposal.count}× de {formatCents(loaded.input.proposal.installmentCents)} (
            {loaded.input.proposal.frequency === "monthly"
              ? "mensal"
              : loaded.input.proposal.frequency === "weekly"
                ? "semanal"
                : "quinzenal"}
            ) · equivale a {formatCents(result.schedule.monthlyEquivalentCents)}/mês · mês mais carregado (
            {formatMonth(`${result.schedule.maxMonth}-01`)}): {formatCents(result.schedule.maxMonthCents)}.
          </p>
          <AdminAlert tone={result.schedule.withinCap === false ? "warning" : "info"}>{scheduleMessage}</AdminAlert>
        </section>
      )}

      {result.categories.length > 0 && (
        <details className="a2-capacity-details">
          <summary>Despesas por categoria ({result.categories.length})</summary>
          <div className="a2-table-frame">
            <table className="a2-table">
              <thead>
                <tr>
                  <th>Categoria</th>
                  <th>Extratos</th>
                  <th>Declarado</th>
                  <th>Considerado</th>
                </tr>
              </thead>
              <tbody>
                {result.categories.map((row) => (
                  <tr key={row.category}>
                    <th>{EXPENSE_CATEGORIES[row.category]}</th>
                    <td>{formatCents(row.statementCents)}</td>
                    <td>{formatCents(row.declaredCents)}</td>
                    <td>
                      {formatCents(row.usedCents)} · {row.source}
                    </td>
                  </tr>
                ))}
                {result.extraCents > 0 && (
                  <tr>
                    <th>Ajustes manuais</th>
                    <td>—</td>
                    <td>—</td>
                    <td>{formatCents(result.extraCents)}</td>
                  </tr>
                )}
                {result.internalMonthlyCents > 0 && (
                  <tr>
                    <th>Parcelas ativas CredCompras</th>
                    <td>—</td>
                    <td>—</td>
                    <td>{formatCents(result.internalMonthlyCents)}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {result.perMonth.length > 0 && (
        <details className="a2-capacity-details">
          <summary>Valores por mês ({result.perMonth.length})</summary>
          <div className="a2-table-frame">
            <table className="a2-table">
              <thead>
                <tr>
                  <th>Mês</th>
                  <th>Entradas</th>
                  <th>Saídas</th>
                </tr>
              </thead>
              <tbody>
                {result.perMonth.map((row) => (
                  <tr key={row.month}>
                    <th>{formatMonth(`${row.month}-01`)}</th>
                    <td>{formatCents(row.incomeCents)}</td>
                    <td>{formatCents(row.expenseCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}

      {watched.length > 0 && (
        <section className="a2-capacity-review">
          <h3>
            Lançamentos que precisam de conferência <AdminBadge tone="warning">{watched.length}</AdminBadge>
          </h3>
          <ul>
            {watched.map((group) => (
              <li key={group.key}>
                <details className="a2-capacity-group">
                  <summary>
                    <strong>{group.label}</strong>
                    <b>{formatCents(group.totalCents)}</b>
                    <small>
                      {group.count} lançamento(s) · {group.direction === "in" ? "entrada" : "saída"} ·{" "}
                      {group.treatment === "excluded" ? "ignorado" : group.treatment === "income" ? "renda" : "despesa"}
                    </small>
                  </summary>
                  <div>
                    <p>
                      {formatCents(group.monthlyAvgCents)}/mês · {cadence(group)}
                      {group.category ? ` · ${EXPENSE_CATEGORIES[group.category]}` : ""}
                    </p>
                    {group.flags.length > 0 && (
                      <ul>
                        {group.flags.map((flag) => (
                          <li key={flag}>{FLAG_TEXT[flag]}</li>
                        ))}
                      </ul>
                    )}
                    <p>
                      <strong>Evidências:</strong>{" "}
                      {group.evidence
                        .map(
                          (item) =>
                            `${documents.get(item.documentId) ?? "extrato"}${item.page ? `, p. ${item.page}` : ""}, ${item.occurredOn.split("-").reverse().join("/")}, ${formatCents(item.amountCents)}`,
                        )
                        .join(" · ")}
                    </p>
                  </div>
                </details>
                {canCredit && (
                  <details className="a2-capacity-correction">
                    <summary>Corrigir classificação</summary>
                    <CapacityAdjustForm
                      applicationId={applicationId}
                      back={back}
                      target="group"
                      targetKey={group.label}
                      button="Salvar ajuste"
                    >
                      <label className="a2-field">
                        Classificar como
                        <select name="category" defaultValue="exclude">
                          <option value="exclude">Ignorar (não é renda nem despesa)</option>
                          <option value="income">Renda</option>
                          <option value="auto">Voltar à classificação automática</option>
                          {Object.entries(EXPENSE_CATEGORIES).map(([key, label]) => (
                            <option key={key} value={key}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </CapacityAdjustForm>
                  </details>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <details className="a2-capacity-details">
        <summary>Leitura dos extratos ({loaded.runs.length})</summary>
        {loaded.runs.length ? (
          <ul>
            {loaded.runs.map((run) => (
              <li key={run.documentId}>
                {documents.get(run.documentId)}: {RUN_STATUS[run.status] ?? run.status}
                {run.status === "done"
                  ? ` · ${run.lineCount} lançamento(s)${run.truncated ? " (resultado parcial por tamanho)" : ""} · ${SOURCE_LABEL[run.source ?? ""] ?? "leitura da imagem"}${run.ocrError && run.ocrError !== "nao_configurado" ? ` (OCR não usado: ${OCR_ERROR_LABEL[run.ocrError] ?? run.ocrError})` : ""}`
                  : ""}
                {run.summary ? ` · ${run.summary}` : ""}
              </li>
            ))}
          </ul>
        ) : (
          <p>Nenhum extrato foi lido ainda. A leitura ocorre após o envio do documento.</p>
        )}
      </details>
      {canCredit && (
        <details className="a2-capacity-details">
          <summary>Ajustar valores usados no cálculo</summary>
          <CapacityAdjustForm
            applicationId={applicationId}
            back={back}
            target="income"
            targetKey="renda"
            category="income"
            button="Registrar renda"
          >
            <label className="a2-field">
              Renda mensal (R$)
              <input name="monthly" inputMode="decimal" required placeholder="5.000,00" />
            </label>
          </CapacityAdjustForm>
          <CapacityAdjustForm
            applicationId={applicationId}
            back={back}
            target="extra"
            targetKey=""
            category="outros"
            button="Registrar despesa"
          >
            <label className="a2-field">
              Nome da despesa
              <input name="target_key" required minLength={3} maxLength={60} placeholder="Ex.: pensão paga em espécie" />
            </label>
            <label className="a2-field">
              Valor mensal (R$)
              <input name="monthly" inputMode="decimal" required />
            </label>
          </CapacityAdjustForm>
          {loaded.adjustments.length > 0 && (
            <ul>
              {loaded.adjustments
                .slice(-8)
                .reverse()
                .map((item) => (
                  <li key={item.id}>
                    {formatDateTime(item.createdAt)} ·{" "}
                    {item.targetType === "income" ? "renda" : item.targetType === "extra" ? `despesa “${item.targetKey}”` : item.targetKey}{" "}
                    → {item.category}
                    {item.monthlyCents !== null ? ` ${formatCents(item.monthlyCents)}` : ""} · {item.reason}
                  </li>
                ))}
            </ul>
          )}
        </details>
      )}
      <details className="a2-capacity-details">
        <summary>Critérios do cálculo</summary>
        <ul>
          {CAPACITY_POLICY_TEXT.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </details>
      {canCredit && <IdentityCheckHistory client={client} applicationId={applicationId} />}
      <p className="a2-muted-copy">
        Serviços externos desta proposta (bureau + biometria): {formatCents(spendTotal)} de {formatCents(limit)}.{" "}
        {spend
          ? SPEND_LABELS.map(([key, label]) => `${formatCents(Number((spend as Record<string, number>)[key] ?? 0))} ${label}`).join(" · ")
          : ""}
        . A IA é contabilizada à parte.
      </p>
    </AdminPanel>
  );
}

function CapacityAdjustForm({
  applicationId,
  back,
  target,
  targetKey,
  category,
  button,
  children,
}: {
  applicationId: string;
  back: string;
  target: string;
  targetKey: string;
  category?: string;
  button: string;
  children: React.ReactNode;
}) {
  return (
    <form action={adjustCapacity} className="a2-capacity-adjust">
      <input type="hidden" name="application_id" value={applicationId} />
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="target_type" value={target} />
      <input type="hidden" name="target_key" value={targetKey} />
      {category && <input type="hidden" name="category" value={category} />}
      {children}
      <label className="a2-field">
        Justificativa
        <input name="reason" required minLength={3} maxLength={300} placeholder="Ex.: conferido no documento" />
      </label>
      <AdminSubmit className="is-secondary">{button}</AdminSubmit>
    </form>
  );
}

async function IdentityCheckHistory({ client, applicationId }: { client: SupabaseClient; applicationId: string }) {
  const [{ data: checks, error }, { data: artifacts, error: artifactsError }] = await Promise.all([
    client
      .from("application_identity_checks")
      .select("id, status, created_at, finished_at, attempts, unavailable_attempts, result")
      .eq("application_id", applicationId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false }),
    client
      .from("application_identity_artifacts")
      .select("id, check_id, attempt, artifact")
      .eq("application_id", applicationId)
      .order("created_at", { ascending: false }),
  ]);
  const status: Record<string, string> = {
    not_configured: "Não configurada",
    pending: "Aguardando o cliente",
    processing: "Comparando",
    verified: "Rosto compatível com o documento",
    failed: "Rosto divergente",
    inconclusive: "Inconclusiva",
    expired: "Link expirado ou substituído",
  };
  const artifactNames: Record<string, string> = {
    document: "documento",
    "document-back": "verso do documento",
    "frame-0": "rosto 1",
    "frame-1": "rosto 2",
    "frame-2": "rosto 3",
    "frame-3": "rosto 4",
  };
  return (
    <details className="a2-capacity-details">
      <summary>Identidade no aceite · {checks?.length ?? 0} verificação(ões)</summary>
      <p>
        <Link href="/operador/identidade">Abrir fila de identidade</Link> · A comparação auxilia a conferência; não é prova de vida
        homologada. A decisão de crédito continua humana.
      </p>
      {error || artifactsError ? (
        <p>Não foi possível carregar o histórico de verificações.</p>
      ) : checks?.length ? (
        <ul>
          {checks.map((check) => {
            const result = check.result as {
              match?: { state?: string; cosine?: number | null };
              quality?: { state?: string; document?: { reasons?: string[] }; frames?: { reasons?: string[] }[] };
              antispoof?: { state?: string };
              reason?: string;
              capture_source?: string;
              thresholds_version?: string;
            } | null;
            const alert = result?.antispoof?.state === "suspect";
            const checkStatus =
              check.status === "failed" && alert && result?.match?.state !== "different"
                ? "Inconclusiva · sinal de foto ou tela"
                : (status[check.status] ?? check.status);
            const evidence = (artifacts ?? []).filter((item) => item.check_id === check.id);
            return (
              <li key={check.id}>
                <details>
                  <summary>
                    {formatDateTime(check.created_at)} · {checkStatus} · {check.attempts} tentativa(s)
                    {check.unavailable_attempts ? ` · ${check.unavailable_attempts} indisponibilidade(s)` : ""}
                  </summary>
                  {check.finished_at && (
                    <p>
                      Origem:{" "}
                      {result?.capture_source === "camera"
                        ? "câmera informada pelo navegador"
                        : result?.capture_source === "upload"
                          ? "foto enviada, sem confirmação de captura ao vivo"
                          : "não confirmada"}
                      .
                    </p>
                  )}
                  <ul>
                    {result?.match && (
                      <li>
                        Comparação: {result.match.state}
                        {typeof result.match.cosine === "number" ? ` · similaridade ${result.match.cosine.toFixed(2)}` : ""}
                      </li>
                    )}
                    {result?.quality && (
                      <li>
                        Qualidade: {result.quality.state} ·{" "}
                        {[
                          ...(result.quality.document?.reasons ?? []),
                          ...(result.quality.frames ?? []).flatMap((frame) => frame.reasons),
                        ].join(", ")}
                      </li>
                    )}
                    {result?.antispoof && <li>Sinal de foto ou tela: {result.antispoof.state}</li>}
                    {result?.reason && <li>Motivo: {result.reason}</li>}
                    {result?.thresholds_version && <li>Versão dos limiares: {result.thresholds_version}</li>}
                  </ul>
                  {evidence.length > 0 && (
                    <p>
                      Evidências:{" "}
                      {evidence.map((item) => (
                        <a key={item.id} href={`/api/operador/identidade-aplicacao/${item.id}`} target="_blank" rel="noreferrer">
                          {artifactNames[item.artifact] ?? item.artifact} · tentativa {item.attempt}　
                        </a>
                      ))}
                    </p>
                  )}
                </details>
              </li>
            );
          })}
        </ul>
      ) : (
        <p>Nenhuma captura foi pedida ao cliente. A conferência documental e humana continua normalmente.</p>
      )}
    </details>
  );
}
