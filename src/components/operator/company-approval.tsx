import Link from "next/link";
import { formatCnpj } from "@/lib/validation/cnpj";

export type ApprovalCompany = { cnpj: string; legal_name: string; address: string };

export const COMPANY_REPRESENTATION_LABEL = "Comprovante de poderes de representação";
export const COMPANY_DOCUMENT_REQUESTS = [
  { label: "Poderes do representante", text: "Envie o contrato social ou a procuração que autoriza o representante a assinar pela empresa.", docs: ["income"] },
  { label: "Extrato da compradora", text: "Envie o extrato bancário da empresa compradora, legível e completo.", docs: ["bank_statement"] },
  { label: "Identidade do representante", text: "Reenvie o RG ou a CNH do representante, legível e sem cortes.", docs: ["identity"] },
];

export function CompanyCreditContext({ company, representative, queryRef }: { company: ApprovalCompany; representative: string; queryRef: string | null }) {
  return <section className="detail-card">
    <h2>Crédito da empresa</h2>
    <p><strong>{company.legal_name}</strong> · CNPJ {formatCnpj(company.cnpj)}</p>
    <p>Representante cadastrado: <strong>{representative}</strong></p>
    <p>Confira os extratos em nome da empresa e o contrato social ou a procuração que dá poderes ao representante.</p>
    {queryRef && <Link className="button-secondary" href={`/operador/consultas?ref=${queryRef}`}>Consultar CNPJ</Link>}
  </section>;
}

export function CompanyApproval({ company }: { company: ApprovalCompany }) {
  return <fieldset className="detail-card">
    <legend>Empresa compradora</legend>
    <p><strong>{company.legal_name}</strong> · CNPJ {formatCnpj(company.cnpj)}</p>
    <p>{company.address}</p>
    <label className="cancel-confirm"><input type="checkbox" name="company_representative_verified" value="yes" required /> Conferi o documento que autoriza o representante da ficha a assinar pela empresa.</label>
  </fieldset>;
}
