import { ImageIcon, MessageCircle } from "lucide-react";
import Link from "next/link";
import { ConfirmAction } from "@/components/confirm-action";
import { PendingSubmit } from "@/components/pending-submit";
import { storeLogoUrl } from "@/lib/store/store-logo";
import { RetryButton } from "@/components/retry-button";
import { StoreToast } from "@/components/store/store-toast";
import { removeStoreLogo, saveStoreLogo, saveStoreWhatsapp } from "@/app/actions/store-edits";
import { requireStore } from "@/lib/store/context";
import { StoreProfileForm } from "./profile-form";
import "./perfil.css";

export default async function StoreProfilePage({ searchParams }: { searchParams: Promise<{ salvo?: string; whatsapp?: string; logo?: string; erro?: string }> }) {
  const { client, membership, storeId } = await requireStore();
  const canEdit = membership.role === "store_admin";
  const [{ data: store, error }, query] = await Promise.all([
    client.from("stores").select("id, name, legal_name, cnpj, phone, whatsapp, email, postal_code, address_line, address_number, address_complement, neighborhood, city, state, logo_path").eq("id", storeId).maybeSingle(),
    searchParams,
  ]);
  if (error || !store) return <div className="page-content store-list-page store-profile ob-page"><header className="ob-hello om-rise"><div><p>Loja · Cadastro</p><h1>Dados da loja</h1><p>Não foi possível carregar o cadastro. A edição fica indisponível até os dados serem consultados.</p></div></header><section className="detail-card" role="alert"><h2>Cadastro indisponível</h2><p>Tente novamente. Se o problema continuar, fale com o suporte.</p><div className="inline-actions"><RetryButton /><Link className="button-secondary" href="/loja/suporte?novo=1#novo">Falar com o suporte</Link></div></section></div>;

  return <div className="page-content store-list-page store-profile ob-page pf-page">
      <StoreToast message={query.salvo ? "Dados da loja salvos." : null} />
      <header className="ob-hello om-rise"><div><p>Loja · Cadastro</p><h1>Dados da loja</h1><p>Usados no contrato, na ficha online e no contato com o cliente. Confira como esses dados aparecem na ficha online.</p></div><div className="ob-acts"><Link className="ob-btn" href="/loja/divulgacao">Ver link e QR da ficha</Link></div></header>
      <nav className="ob-chips" aria-label="Seções do cadastro">
        <a className="ob-chip" href="#identificacao">Identificação e contato</a>
        <a className="ob-chip" href="#endereco">Endereço</a>
        <a className="ob-chip" href="#whatsapp">WhatsApp</a>
        <a className="ob-chip" href="#logo">Logo</a>
        <Link className="ob-chip" href="/loja/tutorial/dados-da-loja">Guia do cadastro</Link>
      </nav>
      <div className="pr-layout">
      <div className="pr-main">
      {!canEdit && <div className="info-banner" role="status">Somente o responsável da loja pode alterar estes dados.</div>}
      <StoreProfileForm canEdit={canEdit} store={{
        name: store.name, legal_name: store.legal_name ?? "", cnpj: store.cnpj ?? "", phone: store.phone ?? "", email: store.email ?? "",
        postal_code: store.postal_code ?? "", address_line: store.address_line ?? "", address_number: store.address_number ?? "",
        address_complement: store.address_complement ?? "", neighborhood: store.neighborhood ?? "", city: store.city ?? "", state: store.state ?? "",
      }} />
      <section className="detail-card om-rise" id="whatsapp">
        <div className="form-panel-heading"><span className="form-step"><MessageCircle size={15} /></span><div><h2>WhatsApp da loja</h2><p>Aparece no botão “Falar com a loja” da ficha online e do simulador público. Sem ele, o botão usa o telefone.</p></div></div>
        {query.whatsapp && <p className="info-banner" role="status">WhatsApp salvo para o contato na ficha online e no simulador público.</p>}
        {query.erro === "whatsapp" && <div className="form-error mb-3" role="alert">Confira o DDD e o número do WhatsApp. Exemplo (11) 99999-9999.</div>}
        <form action={saveStoreWhatsapp} className="target-form">
          <label className="store-filter-field" htmlFor="store-whatsapp">WhatsApp com DDD<input id="store-whatsapp" name="whatsapp" type="tel" inputMode="tel" autoComplete="tel" maxLength={30} placeholder="(11) 99999-9999" defaultValue={store.whatsapp ?? ""} disabled={!canEdit} /></label>
          {canEdit && <PendingSubmit className="button-secondary">Salvar WhatsApp</PendingSubmit>}
        </form>
      </section>

      <section className="detail-card om-rise" id="logo">
        <div className="form-panel-heading"><span className="form-step"><ImageIcon size={15} /></span><div><h2>Logo da loja</h2><p>Quando enviado, aparece no cabeçalho da ficha online. O carnê é da CredMaisPay e mantém a marca dela.</p></div></div>
        {query.logo && <p className="info-banner" role="status">{query.logo === "removido" ? "Logo removido. O cabeçalho da ficha online volta a mostrar as iniciais da loja." : "Logo salvo no cabeçalho da ficha online."}</p>}
        {query.erro?.startsWith("logo") && <div className="form-error mb-3" role="alert">{query.erro === "logo-tamanho" ? "O arquivo passa de 2 MB. Envie uma imagem menor." : query.erro === "logo-tipo" ? "Envie uma imagem PNG, JPG ou WebP." : "Não foi possível salvar o logo. Tente novamente."}</div>}
        {canEdit ? <div className="inline-actions">
          <form action={saveStoreLogo} className="target-form">
            <label className="store-filter-field" htmlFor="store-logo">Imagem PNG, JPG ou WebP, até 2 MB<input id="store-logo" name="logo" type="file" accept="image/png,image/jpeg,image/webp" required /></label>
            <PendingSubmit className="button-secondary">{store.logo_path ? "Trocar logo" : "Enviar logo"}</PendingSubmit>
          </form>
          {store.logo_path && <ConfirmAction action={removeStoreLogo} hidden={{}} label="Remover logo" warning="A prévia volta a mostrar as iniciais da loja." confirmLabel="Quero remover o logo" />}
        </div> : <p className="ob-quiet">{store.logo_path ? "Logo enviado pelo responsável da loja." : "Nenhum logo enviado."}</p>}
      </section>
      </div>
      <aside className="pr-side">
      <section className="ob-card pf-preview om-rise" aria-label="Prévia da ficha online"><div className="ob-head"><div><h2>Como o cliente vê sua loja</h2><p>Cabeçalho da ficha online. Boletos e carnê são da CredMaisPay, com a marca dela.</p></div></div>
        <div className="pf-card">{store.logo_path
          // eslint-disable-next-line @next/next/no-img-element -- public storage URL.
          ? <img className="pf-logo is-image" src={storeLogoUrl(store.logo_path)} alt={`Logo da ${store.name}`} width={52} height={52} />
          : <span className="pf-logo" aria-hidden>{store.name.split(/\s+/).filter(Boolean).slice(0, 2).map((word: string) => word[0]).join("").toUpperCase()}</span>}<div><strong>{store.name}</strong><small>{[store.neighborhood, store.city && `${store.city}${store.state ? `/${store.state}` : ""}`].filter(Boolean).join(" · ") || "Endereço ainda não informado"}</small><small>{store.whatsapp || store.phone || "Sem telefone informado"}</small></div></div>
        <ul className="pr-checks om-stagger" aria-label="O que já está preenchido">{([["WhatsApp", store.whatsapp], ["Telefone", store.phone], ["E-mail", store.email], ["CNPJ", store.cnpj], ["Endereço", store.address_line && store.city]] as const).map(([label, value]) => <li key={label} className={value ? "is-on" : undefined}><i aria-hidden>{value ? "✓" : ""}</i>{label}<span className="screen-reader-only">{value ? ": preenchido" : ": falta preencher"}</span></li>)}</ul></section>
      </aside>
      </div>
    </div>;
}
