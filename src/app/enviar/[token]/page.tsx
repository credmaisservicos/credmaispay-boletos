import type { Metadata } from "next";
import { connection } from "next/server";
import { getPublicSupabaseConfig, serverFetch } from "@/lib/supabase/env";
import { PhoneUploader } from "./phone-uploader";
// Document checklist and photo warnings (store styles; the rest of the file is scoped to the store panel).
import "@/styles/loja-wave.css";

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
    const response = await serverFetch(`${config.url}/rest/v1/rpc/upload_session_info`, {
      method: "POST", cache: "no-store",
      headers: { apikey: config.publishableKey, Authorization: `Bearer ${config.publishableKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_token: token }),
    });
    info = response.ok ? await response.json() as SessionInfo | null : null;
  }
  return <main className="portal-page">
    <section className="portal-card">
      <h1>Enviar documentos</h1>
      {!info ? <p>Este link de fotos venceu ou não é válido. Fale com a loja (ou com quem te atendeu) para receber outro.</p> : <>
        <p>Loja <strong>{info.store_name}</strong>. Tire a foto de cada documento com boa luz, sem cortes, ou escolha o arquivo (foto da galeria ou PDF do app do banco). Obrigatórios: RG ou CNH, comprovante de endereço, extratos bancários dos três últimos meses e um holerite ou outro comprovante de renda.</p>
        <PhoneUploader token={token} initial={info.files.map((file) => file.slot)} expiresAt={info.expires_at} only={only} />
      </>}
    </section>
    <p className="form-microcopy">As fotos vão direto para o armazenamento privado da CredMaisPay. Este link tem validade limitada. <a href="/privacidade">Política de privacidade</a></p>
  </main>;
}
