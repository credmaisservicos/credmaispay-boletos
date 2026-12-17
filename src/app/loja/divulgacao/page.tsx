import { CredComprasIdentity } from "@/components/credcompras-identity";
import QRCode from "qrcode";
import { ChevronDown, Download, MessageCircle } from "lucide-react";
import { PageHeader } from "@/components/chronicle/page-header";
import { CopyButton } from "@/components/copy-button";
import { PrintCarnetButton } from "@/components/billing/print-carnet-button";
import { requireStore } from "@/lib/store/context";
import { OriginLink } from "./origin-link";
import { StoryMaker } from "./story-maker";
import { ShareLinkButton } from "./share-button";
import "./divulgacao.css";
import Link from "next/link";
import { ErrorNote } from "@/components/ui";
import { publicStoreLink } from "@/lib/store/public-link";
import { storeCan } from "@/lib/store/permissions";

/** Store link and printable poster: customers scan, fill the form at home and the store receives it. */
export default async function StorePromotionPage() {
  const { client, storeId, storeName, membership } = await requireStore();
  const { data: store, error } = await client.from("stores").select("slug, city, state").eq("id", storeId).maybeSingle();
  const link = publicStoreLink("ficha", store?.slug);
  if (error || !link) return <div className="chronicle-page"><PageHeader title="Link e cartaz da loja" /><ErrorNote retry>{error ? "Não foi possível carregar os dados da loja." : "O endereço público da loja ainda não está disponível. Fale com o suporte antes de divulgar."}</ErrorNote><Link className="chronicle-button" href="/loja/suporte?novo=1#novo">Falar com o suporte</Link></div>;
  const qrLink = `${link}?ref=qr`;
  const qr = await QRCode.toString(qrLink, { type: "svg", margin: 0, errorCorrectionLevel: "M" });
  const share = `Compre no crediário da ${storeName}! Preencha sua ficha pelo celular, sem sair de casa: ${link}`;
  const whatsappShare = `${share}?ref=whatsapp`;

  return <div className="chronicle-page chronicle-queue store-promotion dv-page">
    <div className="no-print"><PageHeader title="Link e cartaz da ficha online" description="Compartilhe a ficha da loja por link ou QR code."
      actions={storeCan(membership, "propostas_ler") && <><Link className="chronicle-button" href="/loja/fichas">Ver fichas recebidas</Link><Link className="chronicle-button" href="/loja/fichas?visitas=1#visitas">Ver visitas por origem</Link></>} /></div>
    <div className="promotion-workspace">
    <div className="promotion-controls no-print">
    <section className="chronicle-widget dv-hero">
      <div className="dv-body">
        <h2 className="dv-title">Compartilhar a ficha da loja</h2>
        <label className="store-filter-field" htmlFor="store-link">Endereço da ficha online<input id="store-link" type="url" readOnly value={link} /></label>
        <div className="inline-actions">
          <CopyButton value={link} label="Copiar link" className="chronicle-button promotion-primary" />
          <a className="chronicle-button" href={`https://wa.me/?text=${encodeURIComponent(whatsappShare)}`} target="_blank" rel="noreferrer"><MessageCircle size={14} aria-hidden /> Enviar pelo WhatsApp</a>
          <ShareLinkButton title={`Crediário da ${storeName}`} text={share} url={link} />
        </div>
        <a className="row-subtle-link" href={link} target="_blank" rel="noreferrer">Abrir ficha pública</a>
      </div>
      <div className="dv-qr-wrap"><div className="dv-qr" role="img" aria-label="QR code da ficha online da loja" dangerouslySetInnerHTML={{ __html: qr }} /></div>
    </section>

    <section className="chronicle-widget" aria-labelledby="print-promotion">
      <div className="chronicle-widget-header"><div><h2 id="print-promotion">Para o balcão e a vitrine</h2><p>Imprima o cartaz em A4 ou baixe o QR code para usar em outra peça.</p></div></div>
      <div className="inline-actions">
        <PrintCarnetButton label="Imprimir cartaz" />
        <a className="chronicle-button" href={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qr)}`} download={`qr-ficha-${store?.slug ?? "loja"}.svg`}><Download size={14} aria-hidden /> Baixar QR code</a>
        <a className="chronicle-button" href="/loja/certificado">Baixar certificado da loja</a>
        {storeCan(membership, "etiquetas_gerar") && <Link className="chronicle-button" href="/loja/etiquetas">Etiquetas de preço</Link>}
      </div>
    </section>
    {membership.role === "store_admin" && <p id="logo" className="no-print"><Link className="chronicle-button" href="/loja/perfil#logo">Editar logo em Dados da loja</Link></p>}

    </div>
    <article className="promo-poster" aria-label="Cartaz para imprimir">
      <CredComprasIdentity size="lg" />
      <p className="promo-store">{storeName}{store?.city ? ` · ${store.city}${store.state ? `/${store.state}` : ""}` : ""}</p>
      <h2>Compre agora e pague no carnê</h2>
      <p className="promo-sub">Crediário fácil: faça sua ficha pelo celular em poucos minutos.</p>
      <div className="promo-qr" dangerouslySetInnerHTML={{ __html: qr }} />
      <ol className="promo-steps">
        <li><span>1</span>Aponte a câmera para o QR code</li>
        <li><span>2</span>Preencha seus dados e tire as fotos dos documentos</li>
        <li><span>3</span>A loja confirma sua compra no crediário</li>
      </ol>
      <p className="promo-foot">Sujeito a análise de crédito. Boletos emitidos pela CredCompras.</p>
    </article>
    </div>
    <details className="chronicle-widget dv-campaign no-print">
      <summary><strong>Campanhas e redes sociais</strong><ChevronDown size={16} aria-hidden /></summary>
      <div className="dv-kit">
        <OriginLink link={link} storeName={storeName} />
        <StoryMaker storeName={storeName} link={link} qrLink={qrLink} />
      </div>
      <div className="inline-actions">
        <CopyButton value={whatsappShare} label="Copiar texto para Status" />
        <Link className="chronicle-button" href="/loja/materiais">Ver materiais de divulgação</Link>
      </div>
    </details>


  </div>;
}
