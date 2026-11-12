import { MessageCircle } from "lucide-react";
import Link from "next/link";
import { PendingSubmit } from "@/components/pending-submit";
import { RetryButton } from "@/components/retry-button";
import { saveStoreWhatsapp } from "@/app/actions/store-edits";
import { requireStore } from "@/lib/store/context";
import { StoreProfileForm } from "./profile-form";
import "./perfil.css";

export default async function StoreProfilePage({ searchParams }: { searchParams: Promise<{ salvo?: string; whatsapp?: string; erro?: string }> }) {
  const { client, membership, storeId } = await requireStore();
  const canEdit = membership.role === "store_admin";
  const [{ data: store, error }, query] = await Promise.all([
    client.from("stores").select("id, name, legal_name, cnpj, phone, whatsapp, email, postal_code, address_line, address_number, address_complement, neighborhood, city, state").eq("id", storeId).maybeSingle(),
    searchParams,
  ]);
  if (error || !store) return <div className="page-content store-list-page store-profile"><div className="page-heading"><div><h1>Dados da loja</h1><p>Não foi possível carregar o cadastro. A edição fica indisponível até os dados serem consultados.</p></div></div><section className="detail-card" role="alert"><h2>Cadastro indisponível</h2><p>Tente novamente. Se o problema continuar, fale com o suporte.</p><div className="inline-actions"><RetryButton /><Link className="button-secondary" href="/loja/suporte#novo">Falar com o suporte</Link></div></section></div>;

  return <div className="page-content store-list-page store-profile ob-page pf-page">
      <header className="ob-hello"><div><p>Loja · usados no contrato e no contato com o cliente</p><h1>Dados da loja</h1></div><div className="ob-acts"><Link className="ob-btn" href="/loja/divulgacao">Ver link e QR da ficha</Link></div></header>
      <section className="ob-card pf-preview om-rise" aria-label="Prévia da ficha online"><div className="ob-head"><div><h2>Como o cliente vê sua loja</h2><p>Cabeçalho da ficha online. Boletos e carnê são da CredMaisPay, com a marca dela.</p></div></div>
        <div className="pf-card"><span className="pf-logo" aria-hidden>{store.name.split(/\s+/).filter(Boolean).slice(0, 2).map((word: string) => word[0]).join("").toUpperCase()}</span><div><strong>{store.name}</strong><small>{[store.neighborhood, store.city && `${store.city}${store.state ? `/${store.state}` : ""}`].filter(Boolean).join(" · ") || "Endereço ainda não informado"}</small><small>{store.whatsapp || store.phone || "Sem telefone informado"}</small></div></div></section>
      {!canEdit && <div className="info-banner" role="status">Somente o responsável da loja pode alterar estes dados.</div>}
      {query.salvo && <div className="info-banner" role="status">Dados da loja salvos.</div>}
      {query.whatsapp && <div className="info-banner" role="status">WhatsApp da loja salvo.</div>}
      {query.erro === "whatsapp" && <div className="form-error mb-3" role="alert">Confira o WhatsApp: DDD e número, como (11) 99999-9999.</div>}
      <section className="detail-card mb-3" id="whatsapp">
        <div className="form-panel-heading"><span className="form-step"><MessageCircle size={15} /></span><div><h2>WhatsApp da loja</h2><p>Aparece no botão “Falar com a loja” da ficha online e do simulador público. Sem ele, o botão usa o telefone.</p></div></div>
        <form action={saveStoreWhatsapp} className="target-form">
          <label className="store-filter-field" htmlFor="store-whatsapp">WhatsApp com DDD<input id="store-whatsapp" name="whatsapp" type="tel" inputMode="tel" autoComplete="tel" maxLength={30} placeholder="(11) 99999-9999" defaultValue={store.whatsapp ?? ""} disabled={!canEdit} /></label>
          {canEdit && <PendingSubmit className="button-secondary">Salvar WhatsApp</PendingSubmit>}
        </form>
      </section>

      <StoreProfileForm canEdit={canEdit} store={{
        name: store.name, legal_name: store.legal_name ?? "", cnpj: store.cnpj ?? "", phone: store.phone ?? "", email: store.email ?? "",
        postal_code: store.postal_code ?? "", address_line: store.address_line ?? "", address_number: store.address_number ?? "",
        address_complement: store.address_complement ?? "", neighborhood: store.neighborhood ?? "", city: store.city ?? "", state: store.state ?? "",
      }} />
    </div>;
}
