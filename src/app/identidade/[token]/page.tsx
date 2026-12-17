import type { Metadata } from "next";
import { connection } from "next/server";
import { CAPTURE_TOKEN_PATTERN, hashCaptureToken } from "@/lib/identity/capture";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { CaptureForm } from "./capture-form";
import { AutoRefresh } from "@/components/auto-refresh";
import { RetryButton } from "@/components/retry-button";
import { ErrorNote } from "@/components/ui";

export const metadata: Metadata = { title: "Conferir identidade · CredCompras", robots: { index: false, follow: false } };

/** Page the customer opens from the link: the token (not a login) ties it to one proposal. No proposal data is shown. */
export default async function IdentityCapturePage({ params }: { params: Promise<{ token: string }> }) {
  await connection();
  const { token } = await params;
  type Info = { state: "open" | "processing" | "closed"; store_name: string };
  const valid = CAPTURE_TOKEN_PATTERN.test(token);
  const admin = valid ? createSupabaseAdminClient() : null;
  const result = admin ? await admin.rpc("identity_capture_info", { p_token_hash: hashCaptureToken(token) }) : null;
  const info = result?.data as Info | null;
  const unavailable = valid && (!result || Boolean(result.error));
  return <main className="portal-page">
    <section className="portal-card">
      <h1>Conferir sua identidade</h1>
      {unavailable ? <ErrorNote retry>Não foi possível conferir o link agora. Tente novamente usando este mesmo link.</ErrorNote> : info?.state === "processing" ? <>
        <AutoRefresh seconds={5} forSeconds={30} />
        <p role="status">Seu envio está em processamento. A página tenta verificar por até 30 segundos. Se precisar, atualize manualmente.</p>
        <RetryButton label="Atualizar situação" />
      </> : info?.state !== "open" ? <p>Este link já foi usado, venceu ou não é válido. Peça outro link à loja se ainda não enviou as fotos. Se já enviou, acompanhe o próximo passo com a loja.</p> : <>
        <p>A loja <strong>{info.store_name}</strong> pediu que você tire uma selfie para conferirmos se o rosto é o mesmo do documento enviado. Fique num lugar claro, sem óculos escuros ou boné, com o rosto inteiro na tela.</p>
        <p className="form-microcopy">Esta etapa é a conferência de identidade. Quando o contrato estiver disponível, você poderá ler as condições e decidir se quer aceitar.</p>
        <CaptureForm token={token} />
      </>}
    </section>
    <p className="form-microcopy">As fotos da câmera são comparadas na hora e descartadas: guardamos só o resultado da comparação. O resultado ajuda uma pessoa da CredCompras a conferir sua proposta; ele não aprova nem recusa sozinho. <a href="/privacidade">Política de privacidade</a></p>
  </main>;
}
