import { Building2, Mail, MessageCircle } from "lucide-react";
import Link from "next/link";
import { PendingSubmit } from "@/components/pending-submit";
import { storeLogoUrl } from "@/lib/store/store-logo";
import { RetryButton } from "@/components/retry-button";
import { StoreToast } from "@/components/store/store-toast";
import { saveStoreWhatsapp } from "@/app/actions/store-edits";
import { requireStore } from "@/lib/store/context";
import { StoreProfileForm } from "./profile-form";
import "./perfil.css";

export default async function StoreProfilePage({ searchParams }: { searchParams: Promise<{ salvo?: string; whatsapp?: string; erro?: string }> }) {
  const { client, membership, storeId } = await requireStore();
  const canEdit = membership.role === "store_admin";
  const [{ data: store, error }, query] = await Promise.all([
    client.from("stores").select("id, name, legal_name, cnpj, phone, whatsapp, email, postal_code, address_line, address_number, address_complement, neighborhood, city, state, logo_path").eq("id", storeId).maybeSingle(),
    searchParams,
  ]);
  if (error || !store) return <div className="page-content store-list-page store-profile ob-page"><header className="ob-hello om-rise"><div><p>Loja · Cadastro</p><h1>Dados da loja</h1><p>Não foi possível carregar o cadastro. A edição fica indisponível até os dados serem consultados.</p></div></header><section className="detail-card" role="alert"><h2>Cadastro indisponível</h2><p>Tente novamente. Se o problema continuar, fale com o suporte.</p><div className="inline-actions"><RetryButton /><Link className="button-secondary" href="/loja/suporte?novo=1#novo">Falar com o suporte</Link></div></section></div>;

  const cityState = [store.city, store.state].filter(Boolean).join("/");
  const address = [store.address_line, store.address_number, store.address_complement, store.neighborhood, cityState, store.postal_code].filter(Boolean).join(", ");
  return <div className="page-content store-list-page store-profile ob-page pf-page">
      <StoreToast message={query.salvo ? "Contatos salvos." : null} />
      <header className="ob-hello om-rise"><div><p>Loja · Cadastro</p><h1>Dados da loja</h1><p>Confira o cadastro da unidade e os contatos exibidos aos clientes.</p></div><div className="ob-acts"><Link className="ob-btn" href="/loja/divulgacao">Ver link e QR da ficha</Link></div></header>
      <nav className="ob-chips" aria-label="Seções do cadastro">
        <a className="ob-chip" href="#identificacao">Cadastro oficial</a>
        <a className="ob-chip" href="#contatos">Telefone e e-mail</a>
        <a className="ob-chip" href="#whatsapp">WhatsApp</a>
        <Link className="ob-chip" href="/loja/tutorial/dados-da-loja">Guia do cadastro</Link>
      </nav>
      <div className="pr-layout">
      <div className="pr-main">
      <section className="detail-card om-rise" id="identificacao">
        <div className="form-panel-heading"><span className="form-step"><Building2 size={15} aria-hidden /></span><div><h2>Cadastro oficial</h2><p>Usado nos contratos. Solicite uma correção à CredMaisPay pelo suporte.</p></div></div>
        <dl className="pf-registration">
          <div><dt>Nome comercial</dt><dd>{store.name}</dd></div>
          <div><dt>Razão social</dt><dd>{store.legal_name || "Não informada"}</dd></div>
          <div><dt>CNPJ</dt><dd>{store.cnpj || "Não informado"}</dd></div>
          <div id="endereco"><dt>Endereço da loja</dt><dd>{address || "Não informado"}</dd></div>
        </dl>
        <Link className="button-secondary" href="/loja/suporte?novo=1#novo">Solicitar correção</Link>
      </section>
      <section className="detail-card om-rise" id="contatos">
        <div className="form-panel-heading"><span className="form-step"><Mail size={15} aria-hidden /></span><div><h2>Telefone e e-mail</h2><p>{canEdit ? "Contatos comerciais da unidade." : "Somente o responsável pela unidade pode editar os contatos."}</p></div></div>
        {canEdit ? <StoreProfileForm phone={store.phone ?? ""} email={store.email ?? ""} /> : <dl className="pf-registration">
          <div><dt>Telefone</dt><dd>{store.phone || "Não informado"}</dd></div>
          <div><dt>E-mail</dt><dd>{store.email || "Não informado"}</dd></div>
        </dl>}
      </section>
      <section className="detail-card om-rise" id="whatsapp">
        <div className="form-panel-heading"><span className="form-step"><MessageCircle size={15} /></span><div><h2>WhatsApp da loja</h2><p>Aparece no botão “Falar com a loja” da ficha online e do simulador público. Sem ele, o botão usa o telefone.</p></div></div>
        {query.whatsapp && <p className="info-banner" role="status">WhatsApp salvo para o contato na ficha online e no simulador público.</p>}
        {query.erro === "whatsapp" && <div className="form-error mb-3" role="alert">Confira o DDD e o número do WhatsApp. Exemplo (11) 99999-9999.</div>}
        {canEdit ? <form action={saveStoreWhatsapp} className="store-profile-actions">
          <label className="store-filter-field" htmlFor="store-whatsapp">WhatsApp com DDD<input id="store-whatsapp" name="whatsapp" type="tel" inputMode="tel" autoComplete="tel" maxLength={30} placeholder="(11) 99999-9999" defaultValue={store.whatsapp ?? ""} /></label>
          <PendingSubmit className="button-secondary">Salvar WhatsApp</PendingSubmit>
        </form> : <p className="ob-quiet">{store.whatsapp || "WhatsApp não informado."}</p>}
      </section>
      </div>
      <aside className="pr-side">
      <section className="ob-card pf-preview om-rise" aria-label="Prévia da ficha online"><div className="ob-head"><div><h2>Como o cliente vê sua loja</h2><p>Cabeçalho da ficha online. Boletos e carnê são da CredMaisPay, com a marca dela.</p></div></div>
        <div className="pf-card">{store.logo_path
          // eslint-disable-next-line @next/next/no-img-element -- public storage URL.
          ? <img className="pf-logo is-image" src={storeLogoUrl(store.logo_path)} alt={`Logo da ${store.name}`} width={52} height={52} />
          : <span className="pf-logo" aria-hidden>{store.name.split(/\s+/).filter(Boolean).slice(0, 2).map((word: string) => word[0]).join("").toUpperCase()}</span>}<div><strong>{store.name}</strong><small>{[store.neighborhood, cityState].filter(Boolean).join(" · ") || "Endereço ainda não informado"}</small><small>{store.whatsapp || store.phone || "Sem telefone informado"}</small></div></div>
        {canEdit && <Link className="row-subtle-link" href="/loja/divulgacao#logo">Gerenciar logo da ficha online</Link>}
        <ul className="pr-checks om-stagger" aria-label="O que já está preenchido">{([["WhatsApp", store.whatsapp], ["Telefone", store.phone], ["E-mail", store.email], ["CNPJ", store.cnpj], ["Endereço", store.address_line && store.city]] as const).map(([label, value]) => <li key={label} className={value ? "is-on" : undefined}><i aria-hidden>{value ? "✓" : ""}</i>{label}<span className="screen-reader-only">{value ? ": preenchido" : ": falta preencher"}</span></li>)}</ul></section>
      </aside>
      </div>
    </div>;
}
