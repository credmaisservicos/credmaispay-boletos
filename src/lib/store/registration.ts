import { validCpf } from "@/lib/validation/cpf";
import { isValidCnpj, normalizeCnpj } from "@/lib/validation/cnpj";

/** Store segments (tipo de loja). Keep in sync with the stores.segment check in the database. */
export const STORE_SEGMENTS: Record<string, string> = {
  otica: "Ótica",
  moveis: "Móveis e decoração",
  colchoes: "Colchões e cama",
  eletro: "Eletrodomésticos e eletrônicos",
  celulares: "Celulares e acessórios",
  informatica: "Informática",
  roupas: "Roupas e moda",
  calcados: "Calçados",
  joias: "Joias, relógios e semijoias",
  cosmeticos: "Perfumaria e cosméticos",
  materiais_construcao: "Materiais de construção",
  motos_bicicletas: "Motos e bicicletas",
  auto_pecas: "Autopeças e oficina",
  oficina: "Oficina mecânica",
  pneus: "Loja de pneus",
  esportes: "Esporte e fitness",
  instrumentos: "Instrumentos musicais",
  pet: "Pet shop",
  saude: "Saúde (odontologia, clínicas)",
  beleza: "Beleza e estética",
  educacao: "Cursos e educação",
  servicos: "Serviços",
  outro: "Outro",
};

export const AUTOMOTIVE_STORE_SEGMENTS = ["oficina", "pneus"] as const;
type StoreSegment = keyof typeof STORE_SEGMENTS;
export const STORE_SIGNUP_TARGETED_SEGMENTS = Object.keys(STORE_SEGMENTS).filter(
  (segment): segment is Exclude<StoreSegment, "otica" | "outro"> => segment !== "otica" && segment !== "outro",
);
export const OPERATOR_CREATE_STORE_SEGMENTS = Object.keys(STORE_SEGMENTS) as StoreSegment[];

export const REGISTRATION_KEYS = [
  "name", "slug", "person_type", "cnpj", "owner_cpf", "legal_name", "segment", "segment_other", "state_registration",
  "opening_date", "monthly_revenue", "responsible_name", "responsible_cpf", "responsible_phone", "responsible_email",
  "phone", "whatsapp", "email", "website", "postal_code", "address_line", "address_number", "address_complement",
  "neighborhood", "city", "state",
] as const;
export type RegistrationKey = (typeof REGISTRATION_KEYS)[number];
export type RegistrationField = RegistrationKey | "cnpj_card" | "payout_pix_key" | "payout_pix_key_type";
export type RegistrationValues = Partial<Record<RegistrationKey | "payout_pix_key" | "payout_pix_key_type", string>>;
export type RegistrationState = { message?: string; fieldErrors?: Partial<Record<RegistrationField, string>>; values?: RegistrationValues };

const digits = (value: string | undefined) => (value ?? "").replace(/\D/g, "");
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Validates the form; returns the JSON sent to the database or the errors per field. */
export function validateRegistration(values: RegistrationValues, creating: boolean, opticsOnly = false) {
  const errors: Partial<Record<RegistrationKey, string>> = {};
  const v = (key: RegistrationKey) => (values[key] ?? "").trim();
  const type = v("person_type") === "pf" ? "pf" : "pj";
  if (v("name").length < 2 || v("name").length > 120) errors.name = "Informe o nome fantasia (2 a 120 caracteres).";
  if (creating && v("slug") && !/^[a-z0-9-]{2,120}$/.test(v("slug"))) errors.slug = "Use letras minúsculas, números e hífen.";
  if (type === "pj" && !isValidCnpj(v("cnpj"))) errors.cnpj = "CNPJ inválido.";
  if (type === "pf" && !validCpf(v("owner_cpf"))) errors.owner_cpf = "CPF inválido.";
  if (v("legal_name").length < 3) errors.legal_name = type === "pj" ? "Informe a razão social." : "Informe o nome completo do titular.";
  if (opticsOnly && v("segment") !== "otica") errors.segment = "No momento, o cadastro é exclusivo para óticas.";
  else if (!Object.hasOwn(STORE_SEGMENTS, v("segment")) || (creating && !OPERATOR_CREATE_STORE_SEGMENTS.some(segment => segment === v("segment")))) errors.segment = "Selecione um tipo de loja disponível.";
  if (v("segment") === "outro" && v("segment_other").length < 3) errors.segment_other = "Descreva o tipo de loja.";
  if (v("opening_date") && !/^\d{4}-\d{2}-\d{2}$/.test(v("opening_date"))) errors.opening_date = "Data inválida.";
  if (v("monthly_revenue") && !/^\d{1,9}([.,]\d{1,2})?$/.test(v("monthly_revenue").replace(/\./g, ""))) errors.monthly_revenue = "Valor inválido.";
  if (v("responsible_name").length < 3) errors.responsible_name = "Informe o nome do responsável.";
  if (v("responsible_cpf") && !validCpf(v("responsible_cpf"))) errors.responsible_cpf = "CPF do responsável inválido.";
  if (type === "pj" && !v("responsible_cpf")) errors.responsible_cpf = "Informe o CPF do responsável.";
  if (!/^\d{10,11}$/.test(digits(v("responsible_phone")))) errors.responsible_phone = "Celular com DDD.";
  if (v("responsible_email") && !EMAIL.test(v("responsible_email"))) errors.responsible_email = "E-mail inválido.";
  if (!/^\d{10,11}$/.test(digits(v("phone")))) errors.phone = "Telefone com DDD.";
  if (v("whatsapp") && !/^\d{10,11}$/.test(digits(v("whatsapp")))) errors.whatsapp = "WhatsApp com DDD.";
  if (!EMAIL.test(v("email"))) errors.email = "E-mail da loja inválido.";
  if (!/^\d{8}$/.test(digits(v("postal_code")))) errors.postal_code = "CEP com 8 dígitos.";
  for (const key of ["address_line", "address_number", "neighborhood", "city"] as const) if (!v(key)) errors[key] = "Obrigatório.";
  if (!/^[A-Z]{2}$/.test(v("state").toUpperCase())) errors.state = "UF com 2 letras.";
  const revenue = v("monthly_revenue") ? Math.round(Number(v("monthly_revenue").replace(/\./g, "").replace(",", ".")) * 100) : null;
  const slug = v("slug") || v("name").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const data = {
    name: v("name"), slug, person_type: type, cnpj: normalizeCnpj(v("cnpj")), owner_cpf: digits(v("owner_cpf")), legal_name: v("legal_name"),
    segment: v("segment"), segment_other: v("segment_other"), state_registration: v("state_registration"), opening_date: v("opening_date"),
    monthly_revenue_cents: revenue === null ? "" : String(revenue), responsible_name: v("responsible_name"), responsible_cpf: digits(v("responsible_cpf")),
    responsible_phone: digits(v("responsible_phone")), responsible_email: v("responsible_email"), phone: v("phone"), whatsapp: digits(v("whatsapp")),
    email: v("email"), website: v("website"), postal_code: digits(v("postal_code")), address_line: v("address_line"), address_number: v("address_number"),
    address_complement: v("address_complement"), neighborhood: v("neighborhood"), city: v("city"), state: v("state").toUpperCase(),
  };
  return { errors, data, ok: Object.keys(errors).length === 0 };
}

export type StoreRegistrationRow = {
  name: string; slug: string; person_type: string | null; cnpj: string | null; owner_cpf: string | null; legal_name: string | null;
  segment: string | null; segment_other: string | null; state_registration: string | null; opening_date: string | null; monthly_revenue_cents: number | null;
  responsible_name: string | null; responsible_cpf: string | null; responsible_phone: string | null; responsible_email: string | null;
  phone: string | null; whatsapp: string | null; email: string | null; website: string | null; postal_code: string | null; address_line: string | null;
  address_number: string | null; address_complement: string | null; neighborhood: string | null; city: string | null; state: string | null;
};
export const STORE_REGISTRATION_COLUMNS = "name, slug, person_type, cnpj, owner_cpf, legal_name, segment, segment_other, state_registration, opening_date, monthly_revenue_cents, responsible_name, responsible_cpf, responsible_phone, responsible_email, phone, whatsapp, email, website, postal_code, address_line, address_number, address_complement, neighborhood, city, state";

/** Labels of the required fields still empty (stores registered before the complete form). */
export function registrationMissing(store: Partial<StoreRegistrationRow>) {
  const missing: string[] = [];
  const pf = store.person_type === "pf";
  if (pf ? !store.owner_cpf : !store.cnpj) missing.push(pf ? "CPF do titular" : "CNPJ");
  const checks: [keyof StoreRegistrationRow, string][] = [["legal_name", pf ? "nome do titular" : "razão social"], ["segment", "tipo de loja"], ["responsible_name", "responsável"], ["responsible_phone", "celular do responsável"], ["phone", "telefone"], ["email", "e-mail"], ["postal_code", "CEP"], ["address_line", "endereço"], ["city", "cidade"], ["state", "UF"]];
  for (const [key, label] of checks) if (!store[key]) missing.push(label);
  return missing;
}

/** Optional payout Pix key the store informs at signup; the operator confirms it when approving. */
export const PIX_KEY_TYPES: Record<string, string> = { CNPJ: "CNPJ", CPF: "CPF", EMAIL: "E-mail", PHONE: "Celular", RANDOM: "Chave aleatória" };
export type PayoutPixValues = { payout_pix_key?: string; payout_pix_key_type?: string };
export function validatePayoutPix(values: PayoutPixValues) {
  const key = (values.payout_pix_key ?? "").trim();
  const type = (values.payout_pix_key_type ?? "").trim();
  const errors: Partial<Record<keyof PayoutPixValues, string>> = {};
  if (!key && !type) return { errors, data: null };
  if (!Object.hasOwn(PIX_KEY_TYPES, type)) { errors.payout_pix_key_type = "Escolha o tipo da chave Pix."; return { errors, data: null }; }
  const normalized = type === "CNPJ" ? normalizeCnpj(key) : ["EMAIL", "RANDOM"].includes(type) ? key.toLowerCase() : digits(key);
  const valid = type === "CNPJ" ? isValidCnpj(normalized) : type === "CPF" ? validCpf(normalized) : type === "EMAIL" ? EMAIL.test(normalized)
    // Same rule as the Asaas transfer (lib/bank/asaas.ts): mobile with DDD, 11 digits.
    : type === "PHONE" ? /^\d{11}$/.test(normalized) : /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(normalized);
  if (!valid) { errors.payout_pix_key = `Chave Pix inválida para o tipo ${PIX_KEY_TYPES[type]}.`; return { errors, data: null }; }
  return { errors, data: { payout_pix_key: normalized, payout_pix_key_type: type } };
}

type SignupPayoutOwner = Partial<Record<"person_type" | "cnpj" | "owner_cpf" | "responsible_cpf", string>>;

/** Either the store's document or the CPF of the entrepreneur identified on a reviewed CCMEI. */
export function signupPayoutOwnerDocuments(store: SignupPayoutOwner, confirmedMeiOwner = false) {
  if (store.person_type === "pf") return validCpf(store.owner_cpf ?? "") ? [digits(store.owner_cpf)] : [];
  if (store.person_type !== "pj" || !isValidCnpj(store.cnpj ?? "")) return [];
  const allowed = [normalizeCnpj(store.cnpj ?? "")];
  if (confirmedMeiOwner && validCpf(store.responsible_cpf ?? "")) allowed.push(digits(store.responsible_cpf));
  return allowed;
}

export function signupPayoutMatchesDocument(store: SignupPayoutOwner, pix: Required<PayoutPixValues>, confirmedMeiOwner = false) {
  return ["CPF", "CNPJ"].includes(pix.payout_pix_key_type) && signupPayoutOwnerDocuments(store, confirmedMeiOwner).includes(pix.payout_pix_key);
}

/** Form values from a stored row (for editing). */
export function registrationValues(store: StoreRegistrationRow): RegistrationValues {
  return {
    name: store.name, slug: store.slug, person_type: store.person_type ?? "pj", cnpj: store.cnpj ?? "", owner_cpf: store.owner_cpf ?? "", legal_name: store.legal_name ?? "",
    segment: store.segment ?? "", segment_other: store.segment_other ?? "", state_registration: store.state_registration ?? "", opening_date: store.opening_date ?? "",
    monthly_revenue: store.monthly_revenue_cents == null ? "" : (Number(store.monthly_revenue_cents) / 100).toFixed(2).replace(".", ","),
    responsible_name: store.responsible_name ?? "", responsible_cpf: store.responsible_cpf ?? "", responsible_phone: store.responsible_phone ?? "", responsible_email: store.responsible_email ?? "",
    phone: store.phone ?? "", whatsapp: store.whatsapp ?? "", email: store.email ?? "", website: store.website ?? "", postal_code: store.postal_code ?? "",
    address_line: store.address_line ?? "", address_number: store.address_number ?? "", address_complement: store.address_complement ?? "",
    neighborhood: store.neighborhood ?? "", city: store.city ?? "", state: store.state ?? "",
  };
}
