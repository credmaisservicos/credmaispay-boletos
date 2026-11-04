import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AlertTriangle } from "lucide-react";
import { CopyButton } from "@/components/copy-button";
import { formatCents, formatDay } from "@/lib/ui/labels";

/** Setup fee close to blocking the store (1 to 5 days): banner on every store page, with the fee Pix when active.
 * Read with the user's session (the database limits it to the user's own store). */
export async function FeeBlockBanner({ client, storeId, blocked }: { client: SupabaseClient; storeId: string; blocked: boolean }) {
  if (blocked || !storeId) return null;
  const { data } = await client.rpc("store_fee_block_warning");
  const warning = (data as { fee_id: string; amount_cents: number; block_on: string; pix_copy_paste: string | null }[] | null)?.[0];
  if (!warning) return null;
  return <div className="form-error fee-block-banner" role="alert">
    <p><AlertTriangle size={15} className="mr-1 inline" aria-hidden /><strong>Setup de {formatCents(Number(warning.amount_cents))} em aberto.</strong> A loja será bloqueada em {formatDay(warning.block_on)} se não for pago (novas propostas e vendas param). A baixa e o desbloqueio são automáticos.</p>
    <div className="inline-actions">
      {warning.pix_copy_paste && <CopyButton value={warning.pix_copy_paste} label="Copiar Pix copia e cola" className="button-primary" fallback />}
      <Link className="button-secondary" href="/loja/mensalidade">{warning.pix_copy_paste ? "Ver em Mensalidade" : "Gerar o Pix em Mensalidade"}</Link>
    </div>
  </div>;
}
