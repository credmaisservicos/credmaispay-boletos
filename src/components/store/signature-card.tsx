import type { SupabaseClient } from "@supabase/supabase-js";
import { PenLine } from "lucide-react";
import { formatDateTime } from "@/lib/ui/labels";
import { SignaturePad } from "./signature-pad";

/** Signature drawn at the counter: extra evidence next to the contract acceptance in the app. RLS limits who reads it. */
export async function SignatureCard({ client, saleId, storeId, customerName, canSign }: { client: SupabaseClient; saleId: string; storeId: string; customerName: string; canSign: boolean }) {
  const { data: row } = await client.from("sale_signatures").select("object_path, signer_name, created_at").eq("sale_id", saleId).maybeSingle();
  const signed = row ? (await client.storage.from("counter-signatures").createSignedUrl(row.object_path, 120)).data?.signedUrl : null;
  if (!row && !canSign) return null;
  return <section className="detail-card">
    <h2><PenLine size={15} className="mr-1 inline" />Assinatura no balcão</h2>
    {row ? <>
      <p>Assinado por {row.signer_name} em {formatDateTime(row.created_at)}.</p>
      {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL of a private file. */}
      {signed && <img src={signed} alt={`Assinatura de ${row.signer_name}`} className="signature-image" />}
    </> : <>
      <p>Opcional. O cliente assina com o dedo no celular ou tablet da loja. Fica guardada junto do contrato, que ele também aceita pelo app.</p>
      <SignaturePad saleId={saleId} storeId={storeId} defaultName={customerName} />
    </>}
  </section>;
}
