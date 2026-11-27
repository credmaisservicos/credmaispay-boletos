import "server-only";
import { customerRpc } from "@/lib/customer/session";
import type { BankConfig } from "@/lib/bank/asaas-api";
import type { InstallmentPix } from "@/lib/bank/installment-charge";

/** Looks up a valid Pix from an existing boleto, using the same stored payment identifier. */
export function customerBoletoPix(token: string, saleId: string, number: number, agreement: boolean, environment: BankConfig["environment"]) {
  return customerRpc<InstallmentPix>("customer_boleto_pix", {
    p_token: token, p_sale_id: saleId, p_number: number, p_agreement: agreement, p_environment: environment,
  });
}
