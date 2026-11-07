import Image from "next/image";
import QRCode from "qrcode";
import { Download, MessageCircle, Printer } from "lucide-react";
import { CopyButton } from "@/components/copy-button";
import { PrintCarnetButton } from "@/components/billing/print-carnet-button";
import { requireStore } from "@/lib/store/context";
import { OriginLink } from "./origin-link";
import { StoryMaker } from "./story-maker";
import Link from "next/link";
import { ErrorNote } from "@/components/ui";
import { publicStoreLink } from "@/lib/store/public-link";

/** Store link and printable poster: customers scan, fill the form at home and the store receives it. */
export default async function StorePromotionPage() {
  const { client, storeId, storeName } = await requireStore();
  const { data: store, error } = await client.from("stores").select("slug, city, state").eq("id", storeId).maybeSingle();
  const link = publicStoreLink("ficha", store?.slug);
  if (error || !link) return <div className="page-content store-list-page store-complete"><h1>Link e cartaz da loja</h1><ErrorNote retry>{error ? "Não foi possível carregar os dados da loja." : "O endereço público da loja ainda não está disponível. Fale com o suporte antes de divulgar."}</ErrorNote><Link className="button-secondary" href="/loja/suporte#novo">Falar com o suporte</Link></div>;
  const qr = await QRCode.toString(link, { type: "svg", margin: 0, errorCorrectionLevel: "M" });
  const share = `Compre no crediário da ${storeName}! Preencha sua ficha pelo celular, sem sair de casa: ${link}`;

  return <div className="page-content store-list-page store-complete store-promotion">
    <div className="page-heading no-print">
      <div><p className="eyebrow">Área da loja</p><h1>Link e cartaz da loja</h1><p>Divulgue o link: o cliente preenche a ficha e manda as fotos dos documentos pelo celular. A ficha chega em Fichas online.</p></div>
      <div className="inline-actions"><PrintCarnetButton label="Imprimir cartaz" /><Link className="button-secondary" href="/loja/fichas">Ver fichas recebidas</Link><Link className="button-secondary" href="/loja/etiquetas">Criar etiquetas de preço</Link></div>
    </div>

    <section className="detail-card no-print">
      <h2>Link da sua loja</h2>
      <div className="pix-box"><label htmlFor="store-link">Endereço da ficha online</label><textarea id="store-link" readOnly value={link} rows={2} /></div>
      <div className="inline-actions mt-2">
        <CopyButton value={link} label="Copiar link" />
        <a className="button-secondary" href={`https://wa.me/?text=${encodeURIComponent(share)}`} target="_blank" rel="noreferrer"><MessageCircle size={14} /> Compartilhar no WhatsApp</a>
        <CopyButton value={share} label="Copiar texto para Instagram/Status" />
        <a className="button-secondary" href={link} target="_blank" rel="noreferrer">Ver como o cliente vê</a>
        <a className="button-secondary" href={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qr)}`} download={`qr-ficha-${store?.slug ?? "loja"}.svg`}><Download size={14} /> Baixar QR code</a>
        <a className="button-secondary" href="/loja/materiais">Banners e promoções da CredMaisPay</a>
      </div>
    </section>

    <OriginLink link={link} storeName={storeName} />
    <StoryMaker storeName={storeName} link={link} />
    <section className="detail-card no-print"><h2>Certificado de loja parceira</h2><p>Mostre ao cliente que sua loja é credenciada no crediário CredMaisPay.</p><a className="button-secondary" href="/loja/certificado">Baixar certificado (PDF)</a></section>

    <article className="promo-poster" aria-label="Cartaz para imprimir">
      <Image src="/brand/credmaispay.png" alt="CredMaisPay" width={2170} height={725} className="promo-logo" />
      <p className="promo-store">{storeName}{store?.city ? ` · ${store.city}${store.state ? `/${store.state}` : ""}` : ""}</p>
      <h2>Compre agora e pague no carnê</h2>
      <p className="promo-sub">Crediário fácil: faça sua ficha pelo celular em poucos minutos.</p>
      <div className="promo-qr" dangerouslySetInnerHTML={{ __html: qr }} />
      <ol className="promo-steps">
        <li><span>1</span>Aponte a câmera para o QR code</li>
        <li><span>2</span>Preencha seus dados e tire as fotos dos documentos</li>
        <li><span>3</span>A loja confirma sua compra no crediário</li>
      </ol>
      <p className="promo-foot">Sujeito a análise de crédito. Boletos emitidos pela CredMaisPay.</p>
    </article>
    <p className="page-footnote no-print"><Printer size={13} className="mr-1 inline" />O cartaz sai em uma folha A4. Cole no caixa, na vitrine ou no balcão.</p>
  </div>;
}
