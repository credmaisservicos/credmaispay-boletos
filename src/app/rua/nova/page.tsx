import Link from "next/link";
import { headers } from "next/headers";
import { Camera, CheckCircle2, MessageCircle } from "lucide-react";
import { z } from "zod";
import { ErrorNote } from "@/components/ui";
import { requireRole } from "@/lib/auth/access";
import { queryText } from "@/lib/ui/search-params.mjs";
import { ClearFieldSubmissionToken, FieldForm } from "./field-form";

const storeListSchema = z.array(z.object({
  slug: z.string().min(2), name: z.string().min(2), city: z.string().nullable(), state: z.string().nullable(),
}));

/** Field agent fills the credit form with the customer and sends it to a partner store. */
export default async function NewFieldForm({ searchParams }: { searchParams: Promise<{ ok?: string | string[]; loja?: string | string[]; fotos?: string | string[]; referencia?: string | string[] }> }) {
  const { client, user } = await requireRole(["field_agent"]);
  const params = await searchParams;
  const name = queryText(params.ok, 180);
  const storeName = queryText(params.loja, 120);
  const token = queryText(params.fotos, 60);
  const reference = z.uuid().safeParse(queryText(params.referencia, 36)).data;
  if (name && /^[A-Za-z0-9_-]{43}$/.test(token)) {
    const requestHeaders = process.env.STORE_HOST ? null : await headers();
    const host = process.env.STORE_HOST || requestHeaders?.get("x-forwarded-host") || requestHeaders?.get("host") || "";
    const photos = `https://${host.split(",")[0].trim()}/enviar/${token}`;
    return <section className="capp-card capp-done">
      <ClearFieldSubmissionToken agentId={user.id} token={token} />
      <CheckCircle2 size={40} />
      <h2>Ficha de {name} enviada{storeName ? ` para a ${storeName}` : ""}!</h2>
      {reference && <p className="capp-muted">Referência da ficha {reference.slice(0, 8).toUpperCase()}</p>}
      <p className="capp-muted">Agora as fotos dos documentos: RG ou CNH, comprovante de endereço e comprovante de renda (holerite ou extratos dos últimos 3 meses).</p>
      <p className="capp-toast is-bad" role="note">Faça agora: este link de fotos não aparece de novo no painel. Ele vale por 3 dias.</p>
      <a className="capp-button" href={photos}><Camera size={18} /> Tirar fotos agora</a>
      <a className="capp-button is-secondary" href={`https://wa.me/?text=${encodeURIComponent(`Olá, ${name}! Envie as fotos dos seus documentos por este link: ${photos}`)}`} target="_blank" rel="noreferrer"><MessageCircle size={18} /> Mandar o link das fotos ao cliente</a>
      <Link className="capp-button is-secondary" href="/rua/nova">Nova ficha</Link>
      <Link className="capp-button is-secondary" href={reference ? `/rua#ficha-${reference}` : "/rua#rua-forms-title"}>Acompanhar fichas enviadas</Link>
    </section>;
  }
  if (params.ok !== undefined || params.fotos !== undefined) return <section className="capp-card">
    <ErrorNote>Não foi possível recuperar a confirmação e o link das fotos. Confira as fichas enviadas no painel antes de iniciar outra.</ErrorNote>
    <Link className="capp-button is-secondary" href="/rua#rua-forms-title">Ver fichas enviadas</Link>
    <Link className="capp-button is-secondary" href="/rua/nova">Iniciar outra ficha</Link>
  </section>;

  const { data, error } = await client.rpc("field_store_list");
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
    <div className="ob-hello om-rise"><div><p>Assistente rápido</p><h1>Nova ficha de cliente</h1></div></div>
    <FieldForm key={user.id} agentId={user.id} stores={stores} />
  </div>;
}
