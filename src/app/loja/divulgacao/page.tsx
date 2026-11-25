import Image from "next/image";
import QRCode from "qrcode";
import { ChevronDown, Download, MessageCircle } from "lucide-react";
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
  if (error || !link) return <div className="page-content store-list-page store-complete"><h1>Link e cartaz da loja</h1><ErrorNote retry>{error ? "Não foi possível carregar os dados da loja." : "O endereço público da loja ainda não está disponível. Fale com o suporte antes de divulgar."}</ErrorNote><Link className="button-secondary" href="/loja/suporte#novo">Falar com o suporte</Link></div>;
  const qr = await QRCode.toString(link, { type: "svg", margin: 0, errorCorrectionLevel: "M" });
  const share = `Compre no crediário da ${storeName}! Preencha sua ficha pelo celular, sem sair de casa: ${link}`;

  return <div className="page-content store-list-page store-complete store-promotion ob-page dv-page">
    <header className="ob-hello no-print om-rise"><div><p>Divulgação</p><h1>Link e cartaz da ficha online</h1><p>Envie ao cliente para que ele preencha a ficha e anexe os documentos pelo celular.</p></div>
      {storeCan(membership, "vender") && <div className="ob-acts"><Link className="ob-btn" href="/loja/fichas">Ver fichas recebidas</Link></div>}</header>
    <section className="ob-card dv-hero no-print om-rise">
      <div className="dv-body">
        <h2 className="dv-title">Compartilhar a ficha da loja</h2>
        <p className="ob-quiet">Unidade {storeName}</p>
        <label className="store-filter-field" htmlFor="store-link">Endereço da ficha online<input id="store-link" type="url" readOnly value={link} /></label>
        <div className="inline-actions">
          <CopyButton value={link} label="Copiar link" className="button-primary" />
          <a className="button-secondary" href={`https://wa.me/?text=${encodeURIComponent(share)}`} target="_blank" rel="noreferrer"><MessageCircle size={14} aria-hidden /> Enviar pelo WhatsApp</a>
          <ShareLinkButton title={`Crediário da ${storeName}`} text={share} url={link} />
        </div>
        <a className="row-subtle-link" href={link} target="_blank" rel="noreferrer">Ver como o cliente vê (nova aba)</a>
      </div>
      <div className="dv-qr-wrap"><div className="dv-qr" role="img" aria-label="QR code da ficha online da loja" dangerouslySetInnerHTML={{ __html: qr }} /><span className="dv-scan" aria-hidden /></div>
    </section>

    <section className="ob-card no-print" aria-labelledby="print-promotion">
      <div className="ob-head"><div><h2 id="print-promotion">Para o balcão e a vitrine</h2><p>Cartaz A4 e QR code da unidade {storeName}.</p></div></div>
      <div className="inline-actions">
        <PrintCarnetButton label="Imprimir cartaz" />
        <a className="button-secondary" href={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qr)}`} download={`qr-ficha-${store?.slug ?? "loja"}.svg`}><Download size={14} aria-hidden /> Baixar QR code</a>
      </div>
    </section>
    <section className="ob-card no-print" aria-labelledby="outros-materiais">
      <h2 id="outros-materiais">Outros materiais da unidade</h2>
      <div className="inline-actions">
        <a className="button-secondary" href="/loja/certificado">Baixar certificado da loja</a>
        {storeCan(membership, "produtos") && <Link className="button-secondary" href="/loja/etiquetas">Etiquetas de preço</Link>}
      </div>
    </section>
    <details className="ob-card dv-campaign no-print">
      <summary><strong>Campanhas e redes sociais</strong><ChevronDown size={16} aria-hidden /></summary>
      <div className="dv-kit">
        <OriginLink link={link} storeName={storeName} />
        <StoryMaker storeName={storeName} link={link} />
      </div>
      <div className="inline-actions">
        <CopyButton value={share} label="Copiar texto para Status" />
        <Link className="button-secondary" href="/loja/materiais">Ver materiais de divulgação</Link>
      </div>
    </details>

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
  </div>;
}
