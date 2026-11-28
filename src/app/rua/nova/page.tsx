import Link from "next/link";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Camera, CheckCircle2, MessageCircle } from "lucide-react";
import { z } from "zod";
import { ErrorNote } from "@/components/ui";
import { requireRole } from "@/lib/auth/access";
import { fieldReceiptName, readFieldReceipt } from "@/lib/security/field-receipt.mjs";
import { fieldQueueKey } from "@/lib/security/field-queue-key.mjs";
import { isPreviewMode } from "@/lib/preview/client";
import { queryText } from "@/lib/ui/search-params.mjs";
import { formatDateTime } from "@/lib/ui/labels";
import { ClearFieldSubmissionToken, FieldForm } from "./field-form";

const storeListSchema = z.array(z.object({
  slug: z.string().min(2), name: z.string().min(2), city: z.string().nullable(), state: z.string().nullable(),
  segment: z.string().nullish(),
}));
const receiptSchema = z.object({ store_name: z.string(), created_at: z.iso.datetime({ offset: true }).optional(), company: z.boolean().nullish() });

/** Field agent fills the credit form with the customer and sends it to a partner store. */
export default async function NewFieldForm({ searchParams }: { searchParams: Promise<{ referencia?: string | string[]; confirmacao?: string; ok?: string; loja?: string; fotos?: string }> }) {
  const { client, user } = await requireRole(["field_agent"]);
  const params = await searchParams;
  const reference = z.uuid().safeParse(queryText(params.referencia, 80)).data;
  if (params.ok !== undefined || params.loja !== undefined || params.fotos !== undefined) {
    redirect(reference ? `/rua/nova?referencia=${reference}` : "/rua/nova?confirmacao=indisponivel");
  }
  const token = reference
    ? readFieldReceipt((await cookies()).get(fieldReceiptName(reference))?.value, user.id, reference)
    : null;
  if (reference && token) {
    const [result, requestHeaders] = await Promise.all([
      client.rpc("upload_session_info", { p_token: token }),
      process.env.STORE_HOST ? null : headers(),
    ]);
    const receipt = receiptSchema.safeParse(result.data).data;
    const host = process.env.STORE_HOST || requestHeaders?.get("x-forwarded-host") || requestHeaders?.get("host") || "";
    const photos = `https://${host.split(",")[0].trim()}/enviar/${token}`;
    return <section className="capp-card capp-done">
      <ClearFieldSubmissionToken agentId={user.id} token={token} />
      <CheckCircle2 size={40} aria-hidden />
      <h1>Ficha enviada</h1>
      <p className="capp-muted">Protocolo {reference.slice(0, 8).toUpperCase()}</p>
      {receipt && <p className="capp-muted">{receipt.store_name}{receipt.created_at && <> · Enviada em <time dateTime={receipt.created_at}>{formatDateTime(receipt.created_at)}</time></>}</p>}
      <p className="capp-muted">A loja recebeu a ficha e informa os próximos passos da análise de crédito. Acompanhe o andamento pelo protocolo.</p>
      {receipt?.company === true && <p className="capp-muted">Separe o RG ou a CNH do representante, o comprovante de endereço e os extratos bancários da empresa dos últimos 3 meses, além do contrato social ou da procuração que comprova os poderes de representação.</p>}
      {receipt?.company === false && <p className="capp-muted">Separe o RG ou a CNH, o comprovante de endereço, os extratos bancários dos últimos 3 meses e um holerite ou outro comprovante de renda.</p>}
      <p className="capp-muted">O link de fotos vale por 3 dias. Você pode reabrir esta confirmação neste navegador por 30 minutos.</p>
      <a className="capp-button" href={photos}><Camera size={18} /> Tirar fotos agora</a>
      <a className="capp-button is-secondary" href={`https://wa.me/?text=${encodeURIComponent(`Olá! Envie as fotos dos seus documentos por este link: ${photos}`)}`} target="_blank" rel="noreferrer"><MessageCircle size={18} /> Mandar o link das fotos ao cliente</a>
      <Link className="capp-button is-secondary" href="/rua/nova">Nova ficha</Link>
      <Link className="capp-button is-secondary" href={`/rua#ficha-${reference}`}>Acompanhar fichas enviadas</Link>
    </section>;
  }
  if (params.referencia !== undefined || params.confirmacao !== undefined) return <section className="capp-card">
    <h1>Confirmação indisponível</h1>
    <ErrorNote>Confira as fichas enviadas no painel antes de iniciar outra ficha.</ErrorNote>
    <Link className="capp-button is-secondary" href="/rua#rua-forms-title">Ver fichas enviadas</Link>
    <Link className="capp-button is-secondary" href="/rua/nova">Iniciar outra ficha</Link>
  </section>;

  const [{ data, error }, preview] = await Promise.all([client.rpc("field_store_list"), isPreviewMode()]);
  const parsedStores = storeListSchema.safeParse(data);
  if (error || !parsedStores.success) return <section className="capp-card">
    <Link href="/rua" className="capp-back action-control">Voltar ao painel</Link>
    <ErrorNote retry>Não foi possível carregar as lojas parceiras. Tente novamente para preencher a ficha.</ErrorNote>
  </section>;
  const stores = parsedStores.data;
  if (stores.length === 0) return <section className="capp-card">
    <p className="capp-empty">Nenhuma loja parceira está disponível para receber fichas. Consulte seu coordenador ou o suporte.</p>
    <Link className="capp-button is-secondary" href="/rua">Voltar ao painel</Link>
  </section>;
  return <div className="ob-page">
    <div className="ob-hello om-rise"><h1>Nova ficha de cliente</h1></div>
    <FieldForm key={user.id} agentId={user.id} stores={stores} queueKey={preview ? null : fieldQueueKey(user.id)} />
  </div>;
}
