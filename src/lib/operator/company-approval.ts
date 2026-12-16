export type ApprovalCompany = { cnpj: string; legal_name: string; address: string };

export const COMPANY_REPRESENTATION_LABEL = "Comprovante de poderes de representação";
export const COMPANY_DOCUMENT_REQUESTS = [
  { label: "Poderes do representante", text: "Envie o contrato social ou a procuração que autoriza o representante a assinar pela empresa.", docs: ["income"] },
  { label: "Extrato da compradora", text: "Envie o extrato bancário da empresa compradora, legível e completo.", docs: ["bank_statement"] },
  { label: "Identidade do representante", text: "Reenvie o RG ou a CNH do representante, legível e sem cortes.", docs: ["identity"] },
];
