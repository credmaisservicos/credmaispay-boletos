import type { Metadata } from "next";
import { connection } from "next/server";
import { getPublicSupabaseConfig } from "@/lib/supabase/env";
import { PhoneUploader } from "./phone-uploader";

export const metadata: Metadata = { title: "Enviar documentos · CredMaisPay", robots: { index: false, follow: false } };

type SessionInfo = { session_id: string; store_name: string; expires_at: string; files: { slot: string; created_at: string }[] };

/** Page opened on the phone from the QR code: take photos of the customer's documents. */
export default async function PhoneUploadPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ pedidos?: string }> }) {
  await connection();
  const { token } = await params;
  const only = ((await searchParams).pedidos ?? "").split(",").filter((slot) => /^[a-z_0-9]{3,20}$/.test(slot));
  const config = getPublicSupabaseConfig();
  let info: SessionInfo | null = null;
  if (config && /^[A-Za-z0-9_-]{40,60}$/.test(token)) {
    const response = await fetch(`${config.url}/rest/v1/rpc/upload_session_info`, {
      method: "POST", cache: "no-store",
      headers: { apikey: config.publishableKey, Authorization: `Bearer ${config.publishableKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_token: token }),
    });
    info = response.ok ? await response.json() as SessionInfo | null : null;
  }
  return <main className="portal-page">
    <section className="portal-card">
      <h1>Enviar documentos</h1>
      {!info ? <p>Este QR code expirou ou não é válido. Peça para a loja gerar outro na tela da ficha.</p> : <>
        <p>Loja <strong>{info.store_name}</strong>. Tire a foto de cada documento com boa luz, sem cortes. As fotos aparecem na hora na ficha da loja.</p>
        <PhoneUploader token={token} initial={info.files.map((file) => file.slot)} expiresAt={info.expires_at} only={only} />
      </>}
    </section>
    <p className="form-microcopy">As fotos vão direto para o armazenamento privado da CredMaisPay. Este link vale 30 minutos. <a href="/privacidade">Política de privacidade</a></p>
  </main>;
}
