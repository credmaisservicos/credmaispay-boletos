import { isValidCnpj, normalizeCnpj } from "@/lib/validation/cnpj";

export type BuyerCompany = { cnpj: string; legal_name: string; address: string };

export function buyerCompanyFieldsFromForm(form: FormData) {
  const read = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value : "";
  };
  return {
    buyer_type: read("buyer_type"), buyer_cnpj: read("buyer_cnpj"),
    buyer_legal_name: read("buyer_legal_name"), buyer_address: read("buyer_address"),
  };
}

const normalizedText = (value: string) => value.trim().replace(/\s+/g, " ");

export function parseBuyerCompany(fields: {
  buyer_type?: string;
  buyer_cnpj?: string;
  buyer_legal_name?: string;
  buyer_address?: string;
}): { ok: true; value: BuyerCompany | null } | { ok: false; field: string; message: string } {
  const type = fields.buyer_type ?? "";
  const rawCnpj = fields.buyer_cnpj?.trim() ?? "";
  const legalName = normalizedText(fields.buyer_legal_name ?? "");
  const address = normalizedText(fields.buyer_address ?? "");
  if (type === "" || type === "individual") {
    if (!rawCnpj && !legalName && !address) return { ok: true, value: null };
    return { ok: false, field: "buyer_type", message: "Selecione Empresa compradora para informar os dados da empresa." };
  }
  if (type !== "company") return { ok: false, field: "buyer_type", message: "Confira o tipo de comprador." };
  const cnpj = normalizeCnpj(rawCnpj);
  if (rawCnpj.length > 18 || !isValidCnpj(cnpj)) return { ok: false, field: "buyer_cnpj", message: "Informe um CNPJ válido da empresa compradora." };
  if (legalName.length < 3 || legalName.length > 180 || /[\p{Cc}{}]/u.test(legalName)) return { ok: false, field: "buyer_legal_name", message: "Informe a razão social da empresa compradora." };
  if (address.length < 5 || address.length > 300 || /[\p{Cc}{}]/u.test(address)) return { ok: false, field: "buyer_address", message: "Informe o endereço completo da empresa compradora." };
  return { ok: true, value: { cnpj, legal_name: legalName, address } };
}

export function buyerCompanyInitialValues(company: BuyerCompany | null | undefined): Record<string, string> {
  return company
    ? { buyer_type: "company", buyer_cnpj: company.cnpj, buyer_legal_name: company.legal_name, buyer_address: company.address }
    : { buyer_type: "individual" };
}
