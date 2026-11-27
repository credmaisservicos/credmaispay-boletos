import { PIX_KEY_TYPES, STORE_SEGMENTS } from "@/lib/store/registration";
import { maskPhone } from "@/lib/ui/masks";

export type SignupData = Record<string, string | number | null | undefined>;
export type SignupRequest = { id: string; data: SignupData; status: string; origin: string; submitted_at: string; reviewed_at: string | null; reason: string | null; store_id: string | null; parent_request_id: string | null; matrix_parent_store_id: string | null };
export const SIGNUP_COLUMNS = "id, data, status, origin, submitted_at, reviewed_at, reason, store_id, parent_request_id, matrix_parent_store_id";

export const SIGNUP_STATUS: Record<string, { label: string; tone: string }> = {
  pending: { label: "Aguardando análise", tone: "status-pending" },
  needs_correction: { label: "Aguardando correção da loja", tone: "status-review" },
  approved: { label: "Aprovado", tone: "status-approved" },
  rejected: { label: "Recusado", tone: "status-declined" },
};

/** What a complete signup has: used by the list and by the review summary. */
export const SIGNUP_CHECKS: [string, (data: Record<string, unknown>) => boolean][] = [
  ["Dados da loja", (data) => Boolean(data.name && data.segment)],
  ["Documento", (data) => Boolean(data.cnpj || data.owner_cpf)],
  ["Responsável", (data) => Boolean(data.responsible_name || data.owner_name)],
  ["Contato", (data) => Boolean(data.phone || data.email)],
  ["Endereço", (data) => Boolean(data.postal_code && data.city)],
  ["Pix de recebimento", (data) => Boolean(data.payout_pix_key)],
];

export function originLabel(request: Pick<SignupRequest, "origin" | "parent_request_id" | "matrix_parent_store_id">) {
  if (request.matrix_parent_store_id) return "Filial solicitada pela Matriz";
  return request.origin === "revision" || request.parent_request_id ? "Correção ou reanálise" : request.origin === "unit" ? "Unidade adicional de um dono já cadastrado" : request.origin === "site" ? "Site (Cadastre sua loja)" : "Link de cadastro";
}

const brl = (cents: unknown) => cents === null || cents === undefined || cents === "" || Number.isNaN(Number(cents)) ? "" : new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(cents) / 100);
const text = (value: unknown) => value === null || value === undefined ? "" : String(value).trim();

/** Same blocks, in the same order, as the steps the store filled. */
export function signupBlocks(data: SignupData): { title: string; rows: [string, string][] }[] {
  const pf = data.person_type === "pf";
  const segment = data.segment === "outro" ? text(data.segment_other) || "Outro" : STORE_SEGMENTS[text(data.segment)] ?? text(data.segment);
  const blocks: { title: string; rows: [string, string][] }[] = [
    { title: "Loja", rows: [
      ["Unidade adicional da loja", text(data.unit_of)],
      [pf ? "CPF do titular" : "CNPJ", text(pf ? data.owner_cpf : data.cnpj)], ["Nome fantasia", text(data.name)], [pf ? "Titular" : "Razão social", text(data.legal_name)],
      ["Tipo de loja", segment], ["Inscrição estadual", text(data.state_registration)], ["Início das atividades", text(data.opening_date).split("-").reverse().join("/")], ["Faturamento mensal", brl(data.monthly_revenue_cents)],
    ] },
    { title: "Responsável", rows: [["Nome", text(data.responsible_name)], ["CPF", text(data.responsible_cpf)], ["Celular", text(data.responsible_phone)], ["E-mail (recebe o acesso)", text(data.responsible_email)]] },
    { title: "Contato e endereço", rows: [
      ["Telefone", text(data.phone)], ["WhatsApp", maskPhone(text(data.whatsapp))], ["E-mail da loja", text(data.email)], ["Site", text(data.website)],
      ["Endereço", [text(data.address_line) && `${text(data.address_line)}, ${text(data.address_number)}`, text(data.address_complement), text(data.neighborhood), text(data.city) && `${text(data.city)}/${text(data.state)}`, text(data.postal_code)].filter(Boolean).join(" · ")],
    ] },
  ];
  if (text(data.payout_pix_key)) blocks.push({ title: "Recebimento dos repasses", rows: [["Tipo da chave Pix", PIX_KEY_TYPES[text(data.payout_pix_key_type)] ?? text(data.payout_pix_key_type)], ["Chave Pix", text(data.payout_pix_key)], ["Ao aprovar", "Esta chave vira a conta de recebimento da loja. Confira se é da própria loja ou do titular."]] });
  return blocks.map((block) => ({ ...block, rows: block.rows.filter(([, value]) => value) }));
}
