/** Document group a finding talks about (same groups as the "requested documents" of a decision). */
export type FindingGroup = "identity" | "address" | "bank_statement" | "income";

export const FINDING_GROUP_LABELS: Record<FindingGroup, string> = { identity: "Identidade", address: "Endereço", bank_statement: "Extrato", income: "Renda" };

/** Guesses the document type a free-text AI finding refers to (null when it names none). */
export function findingGroup(text: string): FindingGroup | null {
  if (/identidade|\bRG\b|\bCNH\b|documento com foto/i.test(text)) return "identity";
  if (/endere[cç]o|resid[eê]ncia|conta de (luz|[aá]gua|g[aá]s)/i.test(text)) return "address";
  if (/extrato/i.test(text)) return "bank_statement";
  if (/holerite|contracheque|renda|benef[ií]cio|sal[aá]rio/i.test(text)) return "income";
  return null;
}

/** The database document type to its decision group (payslip and other income are both "income"). */
export const documentGroup = (type: string): FindingGroup | null =>
  type === "identity" || type === "address" || type === "bank_statement" ? type : type === "payslip" || type === "other_income" ? "income" : null;

// A finding that only confirms something ("nome confere") is not a request.
const isProblem = (text: string) => /n[aã]o confere|diverg|ileg[ií]vel|cortad|ausente|faltando|falta|vencid|mais de 90|antig|outra pessoa|n[aã]o (foi )?lid|rasura|montagem|incompat|desatualiz/i.test(text)
  || !/\bconfere(m)?\b|leg[ií]vel|compat[ií]vel|ok\b/i.test(text);

/**
 * Pre-fills "Pedir informação" from what the AI pointed out (opinion findings and pre-checks needing attention).
 * Only a draft for the analyst, who edits and sends it; null when there is nothing to ask.
 */
export function aiRequestDraft(opinionFindings: string[], prechecks: { type: string; summary: string | null; findings: string[] }[]) {
  const lines: string[] = [];
  const groups = new Set<FindingGroup>();
  for (const item of prechecks) {
    const group = documentGroup(item.type);
    const text = [item.summary, ...item.findings].filter(Boolean).join("; ");
    if (!text) continue;
    lines.push(text);
    if (group) groups.add(group);
  }
  for (const finding of opinionFindings) {
    if (!isProblem(finding) || lines.includes(finding)) continue;
    lines.push(finding);
    const group = findingGroup(finding);
    if (group) groups.add(group);
  }
  if (!lines.length) return null;
  const header = "Na conferência dos documentos encontramos o seguinte. Envie de novo, legível e completo:";
  let text = header;
  for (const line of lines) {
    const next = `${text}\n- ${line}`;
    if (next.length > 500) break;
    text = next;
  }
  return { text, documents: [...groups] };
}
