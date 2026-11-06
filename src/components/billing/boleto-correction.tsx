import { correctBoleto } from "@/app/actions/financial-management";
import { FinancialForm } from "@/components/billing/financial-form";

export function BoletoCorrection({ kind, id, url, line }: { kind: "installment" | "agreement" | "fee"; id: string; url: string; line: string | null }) {
  return <FinancialForm action={correctBoleto} hidden={{ kind, id, previous_url: url, previous_line: line ?? "" }} label="Corrigir boleto"
    warning="Altera somente o cadastro local. O boleto anterior continua válido no banco até seu cancelamento ou substituição por lá. O link e a linha anteriores ficam na auditoria."
    confirmLabel="Conferi a cobrança no banco e confirmo a correção local">
    <label>Link HTTPS<input name="boleto_url" type="url" pattern="https://.*" maxLength={2048} required defaultValue={url} /></label>
    <label>Linha digitável<input name="digitable_line" maxLength={120} defaultValue={line ?? ""} /></label>
  </FinancialForm>;
}
