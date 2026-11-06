import Link from "next/link";
import { headers } from "next/headers";
import { Camera, CheckCircle2, MessageCircle } from "lucide-react";
import { requireRole } from "@/lib/auth/access";
import { FieldForm } from "./field-form";

/** Field agent fills the credit form with the customer and sends it to a partner store. */
export default async function NewFieldForm({ searchParams }: { searchParams: Promise<{ ok?: string; loja?: string; fotos?: string }> }) {
  const { client } = await requireRole(["field_agent"]);
  const params = await searchParams;
  if (params.ok && params.fotos && /^[A-Za-z0-9_-]{40,60}$/.test(params.fotos)) {
    const host = (await headers()).get("x-forwarded-host") ?? (await headers()).get("host") ?? process.env.STORE_HOST ?? "";
    const photos = `https://${host.split(",")[0].trim()}/enviar/${params.fotos}`;
    return <section className="capp-card capp-done">
      <CheckCircle2 size={40} />
      <h2>Ficha de {params.ok} enviada{params.loja ? ` para a ${params.loja}` : ""}!</h2>
      <p className="capp-muted">Agora as fotos dos documentos: RG ou CNH, comprovante de endereço e comprovante de renda (holerite ou extratos dos últimos 3 meses).</p>
      <p className="capp-toast is-bad" role="note">Faça agora: este link de fotos não aparece de novo no painel. Ele vale por 3 dias.</p>
      <a className="capp-button" href={photos}><Camera size={18} /> Tirar fotos agora</a>
      <a className="capp-button is-secondary" href={`https://wa.me/?text=${encodeURIComponent(`Olá, ${params.ok}! Envie as fotos dos seus documentos por este link: ${photos}`)}`} target="_blank" rel="noreferrer"><MessageCircle size={18} /> Mandar o link das fotos ao cliente</a>
      <Link className="capp-button is-secondary" href="/rua/nova">Nova ficha</Link>
      <Link className="capp-button is-secondary" href="/rua">Voltar ao painel</Link>
    </section>;
  }
  const { data } = await client.rpc("field_store_list");
  const stores = (data ?? []) as { slug: string; name: string; city: string | null; state: string | null }[];
  return <>
    <Link href="/rua" className="capp-back action-control">Voltar</Link>
    <FieldForm stores={stores} />
  </>;
}
