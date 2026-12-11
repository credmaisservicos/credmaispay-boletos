import { ConfirmAction } from "@/components/confirm-action";
import { isPreviewMode } from "@/lib/preview/client";
import { storeCan } from "@/lib/store/permissions";
import { StoreOnboardingCard } from "./onboarding-card";
import { SettingsHeading } from "@/components/chronicle/page-header";
import { Building2, ImageIcon, Mail, MessageCircle } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PendingSubmit } from "@/components/pending-submit";
import { storeLogoUrl } from "@/lib/store/store-logo";
import { RetryButton } from "@/components/retry-button";
import { StoreToast } from "@/components/store/store-toast";
import { removeStoreLogo, saveStoreLogo, saveStoreWhatsapp } from "@/app/actions/store-edits";
import { requireStore } from "@/lib/store/context";
import { StoreProfileForm } from "./profile-form";
import "./perfil.css";

export default async function StoreProfilePage({ searchParams }: { searchParams: Promise<{ salvo?: string; whatsapp?: string; logo?: string; erro?: string }> }) {
  const { client, membership, storeId, blocked, billingCheckError } = await requireStore(true);
  const canEdit = membership.role === "store_admin";
  if (blocked || billingCheckError) {
    const billingHref = billingCheckError ? "/loja/mensalidade?erro=verificacao" : "/loja/mensalidade?bloqueado=1";
    if (!canEdit || await isPreviewMode()) redirect(billingHref);
    return <div className="settings-stack">
      <SettingsHeading title="Dados da loja" description="Consulte o credenciamento da unidade." actions={<Link className="chronicle-button" href={billingHref}>Ver mensalidade</Link>} />
      <StoreOnboardingCard client={client} canReadPayouts={false} />
    </div>;
  }
  const [{ data: store, error }, query, preview] = await Promise.all([
    client.from("stores").select("id, name, legal_name, cnpj, phone, whatsapp, email, postal_code, address_line, address_number, address_complement, neighborhood, city, state, logo_path").eq("id", storeId).maybeSingle(),
    searchParams,
    isPreviewMode(),
  ]);
  if (error || !store) return <div className="settings-stack store-profile"><SettingsHeading title="Dados da loja" description="Confira o cadastro e os contatos da unidade." /><section className="settings-card" role="alert"><h2>Cadastro indisponível</h2><p>Tente novamente. Se o problema continuar, fale com o suporte.</p><div className="inline-actions"><RetryButton /><Link className="chronicle-button" href="/loja/suporte?novo=1#novo">Falar com o suporte</Link></div></section></div>;

  const cityState = [store.city, store.state].filter(Boolean).join("/");
  const address = [store.address_line, store.address_number, store.address_complement, store.neighborhood, cityState, store.postal_code].filter(Boolean).join(", ");
  return <div className="settings-stack store-profile">
      <StoreToast message={query.salvo ? "Contatos salvos." : null} />
      <SettingsHeading title="Dados da loja" description="Confira o cadastro e os contatos exibidos aos clientes." />

      <section className="settings-card" id="logo" aria-label="Marca e ficha online"><div><h2>Como o cliente vê sua loja</h2><p>Cabeçalho da ficha online. Boletos e carnê são da CredMaisPay, com a marca dela.</p></div>
        <div className="settings-hero pf-card">{store.logo_path
          // eslint-disable-next-line @next/next/no-img-element -- public storage URL.
          ? <img className="pf-logo is-image" src={storeLogoUrl(store.logo_path)} alt={`Logo da ${store.name}`} width={52} height={52} />
          : <span className="pf-logo" aria-hidden>{store.name.split(/\s+/).filter(Boolean).slice(0, 2).map((word: string) => word[0]).join("").toUpperCase()}</span>}<div><strong>{store.name}</strong><small>{[store.neighborhood, cityState].filter(Boolean).join(" · ") || "Endereço ainda não informado"}</small><small>{store.whatsapp || store.phone || "Sem telefone informado"}</small></div></div>
        <p><Link className="row-subtle-link" href="/loja/divulgacao">Abrir Link e cartaz da ficha online</Link></p>
        <ul className="pr-checks" aria-label="O que já está preenchido">{([["WhatsApp", store.whatsapp], ["Telefone", store.phone], ["E-mail", store.email], ["CNPJ", store.cnpj], ["Endereço", store.address_line && store.city]] as const).map(([label, value]) => <li key={label} className={value ? "is-on" : undefined}><i aria-hidden>{value ? "✓" : ""}</i>{label}<span className="screen-reader-only">{value ? ": preenchido" : ": falta preencher"}</span></li>)}</ul>
      {canEdit && <div className="settings-stack" aria-labelledby="promotion-logo">
      <div className="form-panel-heading"><span className="form-step"><ImageIcon size={15} aria-hidden /></span><div><h3 id="promotion-logo">Logo da ficha online</h3><p>A imagem aparece no cabeçalho da ficha que os clientes recebem.</p></div></div>
      {query.logo && <p className="info-banner" role="status">{query.logo === "removido" ? "Logo removido da ficha online." : "Logo salvo na ficha online."}</p>}
      {query.erro?.startsWith("logo") && <p className="form-error" role="alert">{query.erro === "logo-tamanho" ? "Envie uma imagem de até 2 MB." : query.erro === "logo-tipo" ? "Envie uma imagem PNG, JPG ou WebP." : "Não foi possível salvar o logo. Tente novamente."}</p>}
      <form action={saveStoreLogo} className="store-profile-actions">
        <div className="form-field"><label htmlFor="store-logo">Imagem PNG, JPG ou WebP, até 2 MB</label><input id="store-logo" name="logo" type="file" accept="image/png,image/jpeg,image/webp" required /></div>
        <PendingSubmit className="button-secondary" pendingLabel="Enviando…">{store.logo_path ? "Trocar logo" : "Enviar logo"}</PendingSubmit>
      </form>
      {store.logo_path && <div className="inline-actions"><ConfirmAction action={removeStoreLogo} hidden={{}} label="Remover logo" warning="A ficha online volta a mostrar as iniciais da loja." confirmLabel="Quero remover o logo" /></div>}
      </div>}
      </section>
      <section className="settings-card" id="identificacao">
        <div className="form-panel-heading"><span className="form-step"><Building2 size={15} aria-hidden /></span><div><h2>Cadastro oficial</h2><p>Usado nos contratos. Solicite uma correção à CredMaisPay pelo suporte.</p></div></div>
        <dl className="pf-registration">
          <div><dt>Nome comercial</dt><dd>{store.name}</dd></div>
          <div><dt>Razão social</dt><dd>{store.legal_name || "Não informada"}</dd></div>
          <div><dt>CNPJ</dt><dd>{store.cnpj || "Não informado"}</dd></div>
          <div id="endereco"><dt>Endereço da loja</dt><dd>{address || "Não informado"}</dd></div>
        </dl>
        <Link className="chronicle-button" href="/loja/suporte?novo=1#novo">Solicitar correção</Link>
      </section>
      <section className="settings-card" id="contatos">
        <div className="form-panel-heading"><span className="form-step"><Mail size={15} aria-hidden /></span><div><h2>Telefone e e-mail</h2><p>{canEdit ? "Contatos comerciais da unidade." : "Somente o responsável pela unidade pode editar os contatos."}</p></div></div>
        {canEdit ? <StoreProfileForm phone={store.phone ?? ""} email={store.email ?? ""} /> : <dl className="pf-registration">
          <div><dt>Telefone</dt><dd>{store.phone || "Não informado"}</dd></div>
          <div><dt>E-mail</dt><dd>{store.email || "Não informado"}</dd></div>
        </dl>}
      </section>
      <section className="settings-card" id="whatsapp">
        <div className="form-panel-heading"><span className="form-step"><MessageCircle size={15} /></span><div><h2>WhatsApp da loja</h2><p>Aparece no botão “Falar com a loja” da ficha online e do simulador público. Sem ele, o botão usa o telefone.</p></div></div>
        {query.whatsapp && <p className="info-banner" role="status">WhatsApp salvo para o contato na ficha online e no simulador público.</p>}
        {query.erro === "whatsapp" && <div className="form-error mb-3" role="alert">Confira o DDD e o número do WhatsApp. Exemplo (11) 99999-9999.</div>}
        {canEdit ? <form action={saveStoreWhatsapp} className="store-profile-actions">
          <label className="store-filter-field" htmlFor="store-whatsapp">WhatsApp com DDD<input id="store-whatsapp" name="whatsapp" type="tel" inputMode="tel" autoComplete="tel" maxLength={30} placeholder="(11) 99999-9999" defaultValue={store.whatsapp ?? ""} /></label>
          <PendingSubmit className="chronicle-button">Salvar WhatsApp</PendingSubmit>
        </form> : <p className="ob-quiet">{store.whatsapp || "WhatsApp não informado."}</p>}
      </section>
      {canEdit && !preview && <StoreOnboardingCard client={client} canReadPayouts={storeCan(membership, "repasses_ler")} />}
    </div>;
}
