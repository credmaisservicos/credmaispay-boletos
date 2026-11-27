import Image from "next/image";
import QRCode from "qrcode";
import { ChevronDown, Download, ImageIcon, MessageCircle } from "lucide-react";
import { ConfirmAction } from "@/components/confirm-action";
import { PendingSubmit } from "@/components/pending-submit";
import { removeStoreLogo, saveStoreLogo } from "@/app/actions/store-edits";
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
export default async function StorePromotionPage({ searchParams }: { searchParams: Promise<{ logo?: string; erro?: string }> }) {
  const { client, storeId, storeName, membership } = await requireStore();
  const [{ data: store, error }, query] = await Promise.all([
    client.from("stores").select("slug, city, state, logo_path").eq("id", storeId).maybeSingle(),
    searchParams,
  ]);
  const link = publicStoreLink("ficha", store?.slug);
  if (error || !link) return <div className="page-content store-list-page store-complete"><h1>Link e cartaz da loja</h1><ErrorNote retry>{error ? "Não foi possível carregar os dados da loja." : "O endereço público da loja ainda não está disponível. Fale com o suporte antes de divulgar."}</ErrorNote><Link className="button-secondary" href="/loja/suporte?novo=1#novo">Falar com o suporte</Link></div>;
  const qrLink = `${link}?ref=qr`;
  const qr = await QRCode.toString(qrLink, { type: "svg", margin: 0, errorCorrectionLevel: "M" });
  const share = `Compre no crediário da ${storeName}! Preencha sua ficha pelo celular, sem sair de casa: ${link}`;
  const whatsappShare = `${share}?ref=whatsapp`;

  return <div className="page-content store-list-page store-complete store-promotion ob-page dv-page">
    <header className="ob-hello no-print om-rise"><div><p>Divulgação</p><h1>Link e cartaz da ficha online</h1><p>Envie ao cliente para que ele preencha a ficha e anexe os documentos pelo celular.</p></div>
      {storeCan(membership, "propostas_ler") && <div className="ob-acts"><Link className="ob-btn" href="/loja/fichas">Ver fichas recebidas</Link><Link className="ob-btn" href="/loja/fichas?visitas=1#visitas">Ver visitas por origem</Link></div>}</header>
    <section className="ob-card dv-hero no-print om-rise">
      <div className="dv-body">
        <h2 className="dv-title">Compartilhar a ficha da loja</h2>
        <label className="store-filter-field" htmlFor="store-link">Endereço da ficha online<input id="store-link" type="url" readOnly value={link} /></label>
        <div className="inline-actions">
          <CopyButton value={link} label="Copiar link" className="button-primary" />
          <a className="button-secondary" href={`https://wa.me/?text=${encodeURIComponent(whatsappShare)}`} target="_blank" rel="noreferrer"><MessageCircle size={14} aria-hidden /> Enviar pelo WhatsApp</a>
          <ShareLinkButton title={`Crediário da ${storeName}`} text={share} url={link} />
        </div>
        <a className="row-subtle-link" href={link} target="_blank" rel="noreferrer">Ver como o cliente vê (nova aba)</a>
      </div>
      <div className="dv-qr-wrap"><div className="dv-qr" role="img" aria-label="QR code da ficha online da loja" dangerouslySetInnerHTML={{ __html: qr }} /><span className="dv-scan" aria-hidden /></div>
    </section>

    <section className="ob-card no-print" aria-labelledby="print-promotion">
      <div className="ob-head"><div><h2 id="print-promotion">Para o balcão e a vitrine</h2><p>Imprima o cartaz em A4 ou baixe o QR code para usar em outra peça.</p></div></div>
      <div className="inline-actions">
        <PrintCarnetButton label="Imprimir cartaz" />
        <a className="button-secondary" href={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qr)}`} download={`qr-ficha-${store?.slug ?? "loja"}.svg`}><Download size={14} aria-hidden /> Baixar QR code</a>
        <a className="button-secondary" href="/loja/certificado">Baixar certificado da loja</a>
        {storeCan(membership, "etiquetas_gerar") && <Link className="button-secondary" href="/loja/etiquetas">Etiquetas de preço</Link>}
      </div>
    </section>
    <details className="ob-card dv-campaign no-print">
      <summary><strong>Campanhas e redes sociais</strong><ChevronDown size={16} aria-hidden /></summary>
      <div className="dv-kit">
        <OriginLink link={link} storeName={storeName} />
        <StoryMaker storeName={storeName} link={link} qrLink={qrLink} />
      </div>
      <div className="inline-actions">
        <CopyButton value={whatsappShare} label="Copiar texto para Status" />
        <Link className="button-secondary" href="/loja/materiais">Ver materiais de divulgação</Link>
      </div>
    </details>

    {membership.role === "store_admin" && <section className="ob-card no-print" id="logo" aria-labelledby="promotion-logo">
      <div className="form-panel-heading"><span className="form-step"><ImageIcon size={15} aria-hidden /></span><div><h2 id="promotion-logo">Logo da ficha online</h2><p>A imagem aparece no cabeçalho da ficha que os clientes recebem.</p></div></div>
      {query.logo && <p className="info-banner" role="status">{query.logo === "removido" ? "Logo removido da ficha online." : "Logo salvo na ficha online."}</p>}
      {query.erro?.startsWith("logo") && <p className="form-error" role="alert">{query.erro === "logo-tamanho" ? "Envie uma imagem de até 2 MB." : query.erro === "logo-tipo" ? "Envie uma imagem PNG, JPG ou WebP." : "Não foi possível salvar o logo. Tente novamente."}</p>}
      <form action={saveStoreLogo} className="store-profile-actions">
        <div className="form-field"><label htmlFor="store-logo">Imagem PNG, JPG ou WebP, até 2 MB</label><input id="store-logo" name="logo" type="file" accept="image/png,image/jpeg,image/webp" required /></div>
        <PendingSubmit className="button-secondary" pendingLabel="Enviando…">{store?.logo_path ? "Trocar logo" : "Enviar logo"}</PendingSubmit>
      </form>
      {store?.logo_path && <div className="inline-actions"><ConfirmAction action={removeStoreLogo} hidden={{}} label="Remover logo" warning="A ficha online volta a mostrar as iniciais da loja." confirmLabel="Quero remover o logo" /></div>}
    </section>}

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
