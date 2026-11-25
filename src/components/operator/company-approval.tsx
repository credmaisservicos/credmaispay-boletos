import { formatCnpj } from "@/lib/validation/cnpj";

export type ApprovalCompany = { cnpj: string; legal_name: string; address: string };

export function CompanyApproval({ company }: { company: ApprovalCompany }) {
  return <fieldset className="detail-card">
    <legend>Empresa compradora</legend>
    <p><strong>{company.legal_name}</strong> · CNPJ {formatCnpj(company.cnpj)}</p>
    <p>{company.address}</p>
    <label className="cancel-confirm"><input type="checkbox" name="company_representative_verified" value="yes" required /> Conferi o documento que autoriza o representante da ficha a assinar pela empresa.</label>
  </fieldset>;
}
