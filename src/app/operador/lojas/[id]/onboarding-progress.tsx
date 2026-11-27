import { z } from "zod";
import { requireOperator } from "@/lib/operator/context";
import { isPreviewMode } from "@/lib/preview/client";
import { formatDateTime } from "@/lib/ui/labels";

const progressSchema = z.object({
  mfa_verified: z.boolean(), payout_verified: z.boolean(), idle: z.boolean(),
  credentialed_at: z.string().nullable(), first_application_at: z.string().nullable(), first_sale_at: z.string().nullable(),
});

export async function StoreOnboardingProgress({ storeId }: { storeId: string }) {
  const { client } = await requireOperator();
  if (await isPreviewMode()) return null;
  const { data, error } = await client.rpc("operator_store_onboarding_status", { p_store_id: storeId });
  const result = progressSchema.safeParse(data);
  if (error || !result.success) return <p className="form-error" role="alert">Não foi possível conferir o progresso do credenciamento.</p>;
  const progress = result.data;
  const date = (timestamp: string | null) => timestamp ? formatDateTime(timestamp) : "Pendente";

  return <>
    {progress.idle && <p className="info-banner" role="status">Credenciamento sem avanço há pelo menos 7 dias. A unidade ainda não registrou a primeira venda.</p>}
    <dl className="detail-data-grid mt-3">
      <div className="data-item"><dt>Credenciada em</dt><dd><strong>{date(progress.credentialed_at)}</strong></dd></div>
      <div className="data-item"><dt>2FA do responsável</dt><dd><strong>{progress.mfa_verified ? "Ativa" : "Pendente"}</strong></dd></div>
      <div className="data-item"><dt>Pix de recebimento</dt><dd><strong>{progress.payout_verified ? "Conferido" : "Pendente"}</strong></dd></div>
      <div className="data-item"><dt>Primeira solicitação</dt><dd><strong>{date(progress.first_application_at)}</strong></dd></div>
      <div className="data-item"><dt>Primeira venda</dt><dd><strong>{date(progress.first_sale_at)}</strong></dd></div>
    </dl>
  </>;
}
