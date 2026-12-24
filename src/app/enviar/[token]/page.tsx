import type { Metadata } from "next";
import { connection } from "next/server";
import { readPublicRpc } from "@/lib/supabase/public-rpc-view";
import { requestedPhoneSlots } from "@/lib/uploads/phone-checklist";
import { ErrorNote } from "@/components/ui";
import { PhoneUploader } from "./phone-uploader";
// Document checklist and photo warnings (store styles; the rest of the file is scoped to the store panel).
import "@/styles/loja-wave.css";

export const metadata: Metadata = { title: "Enviar documentos · CredCompras", robots: { index: false, follow: false } };

type SessionInfo = { session_id: string; store_name: string; expires_at: string; files: { slot: string; created_at: string }[]; company?: boolean | null; closed?: boolean; statement_reference?: string | null };

/** Page opened on the phone from the QR code: take photos of the customer's documents. */
export default async function PhoneUploadPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ pedidos?: string | string[]; empresa?: string | string[]; pdf?: string | string[] }> }) {
  await connection();
  const { token } = await params;
  const query = await searchParams;
  const result = /^[A-Za-z0-9_-]{40,60}$/.test(token)
    ? await readPublicRpc<SessionInfo>("upload_session_info", { p_token: token })
    : null;
  const info = result?.status === "ok" ? result.data : null;
  const company = info?.company ?? (query.empresa === "1");
  const only = requestedPhoneSlots(query.pedidos, company);
  const pdfSlots = requestedPhoneSlots(query.pdf, company)?.filter((slot) => slot.startsWith("bank_statement_")) ?? [];
  return <main className="portal-page">
    <section className="portal-card">
      <h1>Enviar documentos</h1>
      {result?.status === "unavailable" && <ErrorNote retry>Não foi possível carregar o pedido de documentos. Tente novamente usando este mesmo link.</ErrorNote>}
      {only === null && <p>O pedido de documentos não pôde ser lido. Confira se você abriu o link completo ou fale com a loja.</p>}
      {only !== null && result?.status !== "unavailable" && !info && <p>Este link de fotos venceu ou não é válido. Fale com a loja (ou com quem te atendeu) para receber outro.</p>}
      {only && info && <>
        <p>Loja <strong>{info.store_name}</strong>{only.length > 0 ? " · documentos solicitados pela loja" : ""}.</p>
        {!info.closed && <p>Tire a foto de cada documento com boa luz, sem cortes, ou escolha um arquivo da galeria ou do banco.</p>}
        <PhoneUploader token={token} initial={info.files.map((file) => file.slot)} expiresAt={info.expires_at} only={only} pdfSlots={pdfSlots} company={company} initiallyClosed={info.closed} statementReference={info.statement_reference} />
      </>}
    </section>
    <p className="form-microcopy">As fotos vão direto para o armazenamento privado da CredCompras. Este link tem validade limitada. <a href="/privacidade">Política de privacidade</a></p>
  </main>;
}
