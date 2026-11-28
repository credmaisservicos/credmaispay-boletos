import type { Database } from "@/lib/supabase/database.types";

/** One row of the audited contract read; the session client is untyped, so callers name the row. */
export type AuditedSaleContract = Database["public"]["Functions"]["read_audited_sale_contract"]["Returns"][number];

/** Placeholders filled by the database (private.render_contract) when the contract is generated. */
export const CONTRACT_PLACEHOLDERS: { key: string; label: string }[] = [
  { key: "{{cliente}}", label: "nome completo do cliente" },
  { key: "{{cpf}}", label: "CPF do cliente" },
  { key: "{{endereco_cliente}}", label: "endereço do cliente" },
  { key: "{{loja}}", label: "razão social (ou nome) da loja" },
  { key: "{{documento_loja}}", label: "CNPJ ou CPF da loja" },
  { key: "{{endereco_loja}}", label: "endereço da loja" },
  { key: "{{credora}}", label: "razão social da CredMaisPay (Contato no carnê)" },
  { key: "{{documento_credora}}", label: "CNPJ da CredMaisPay" },
  { key: "{{endereco_credora}}", label: "endereço da CredMaisPay" },
  { key: "{{contato_credora}}", label: "telefone e e-mail de atendimento" },
  { key: "{{protocolo}}", label: "protocolo da venda" },
  { key: "{{produto}}", label: "produto ou descrição" },
  { key: "{{valor_venda}}", label: "preço à vista" },
  { key: "{{entrada}}", label: "valor da entrada" },
  { key: "{{valor_financiado}}", label: "valor financiado" },
  { key: "{{acrescimo_total}}", label: "acréscimo total do parcelamento" },
  { key: "{{taxa_mensal}}", label: "taxa comercial efetiva ao mês" },
  { key: "{{taxa_anual}}", label: "taxa comercial efetiva ao ano" },
  { key: "{{cet_anual}}", label: "custo efetivo total ao ano" },
  { key: "{{parcelas}}", label: "quantidade de parcelas" },
  { key: "{{frequencia}}", label: "periodicidade (mensal, quinzenal, semanal)" },
  { key: "{{total_parcelas}}", label: "soma das parcelas" },
  { key: "{{total_a_prazo}}", label: "total a prazo (entrada + parcelas)" },
  { key: "{{vencimentos}}", label: "lista de vencimentos e valores" },
  { key: "{{multa}}", label: "multa por atraso" },
  { key: "{{juros}}", label: "juros de mora ao mês" },
  { key: "{{data}}", label: "data de geração" },
];

const REQUIRED_CONTRACT_FIELDS = ["{{total_a_prazo}}", "{{parcelas}}", "{{vencimentos}}", "{{multa}}", "{{juros}}", "{{cet_anual}}", "{{credora}}", "{{documento_credora}}"];

export function missingContractFields(body: string) {
  return REQUIRED_CONTRACT_FIELDS.filter(field => !body.includes(field));
}

export function compareContractTemplate(previous: string, draft: string) {
  const before = previous.replace(/\r\n/g, "\n").trim();
  const after = draft.replace(/\r\n/g, "\n").trim();
  if (before === after) return null;

  const oldLines = before ? before.split("\n") : [];
  const newLines = after ? after.split("\n") : [];
  let first = 0;
  let oldEnd = oldLines.length;
  let newEnd = newLines.length;
  while (first < oldEnd && first < newEnd && oldLines[first] === newLines[first]) first++;
  while (oldEnd > first && newEnd > first && oldLines[oldEnd - 1] === newLines[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }
  return { before: oldLines.slice(first, oldEnd).join("\n"), after: newLines.slice(first, newEnd).join("\n") };
}
