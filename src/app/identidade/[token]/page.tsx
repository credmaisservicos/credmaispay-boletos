import type { Metadata } from "next";
import { connection } from "next/server";
import { CAPTURE_TOKEN_PATTERN, hashCaptureToken } from "@/lib/identity/capture";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { CaptureForm } from "./capture-form";

export const metadata: Metadata = { title: "Conferir identidade · CredMaisPay", robots: { index: false, follow: false } };

/** Page the customer opens from the link: the token (not a login) ties it to one proposal. No proposal data is shown. */
export default async function IdentityCapturePage({ params }: { params: Promise<{ token: string }> }) {
  await connection();
  const { token } = await params;
  type Info = { state: "open" | "processing" | "closed"; store_name: string };
  const admin = createSupabaseAdminClient();
  const info = admin && CAPTURE_TOKEN_PATTERN.test(token)
    ? (await admin.rpc("identity_capture_info", { p_token_hash: hashCaptureToken(token) })).data as Info | null
    : null;
  return <main className="portal-page">
    <section className="portal-card">
      <h1>Conferir sua identidade</h1>
      {info?.state === "processing" ? <>
        <p>Já existe um envio em andamento. Aguarde alguns instantes e atualize esta página.</p>
        <a className="button-primary" href={`/identidade/${token}`}>Atualizar página</a>
      </> : info?.state !== "open" ? <p>Este link já foi usado, venceu ou não é válido. Peça outro a quem te atendeu.</p> : <>
        <p>A loja <strong>{info.store_name}</strong> pediu que você tire uma selfie para conferirmos se o rosto é o mesmo do documento enviado. Fique num lugar claro, sem óculos escuros ou boné, com o rosto inteiro na tela.</p>
        <CaptureForm token={token} />
      </>}
    </section>
    <p className="form-microcopy">As fotos da câmera são comparadas na hora e descartadas: guardamos só o resultado da comparação. O resultado ajuda uma pessoa da CredMaisPay a conferir sua proposta; ele não aprova nem recusa sozinho. <a href="/privacidade">Política de privacidade</a></p>
  </main>;
}
