import { MessageCircle } from "lucide-react";
import Link from "next/link";
import { PendingSubmit } from "@/components/pending-submit";
import { RetryButton } from "@/components/retry-button";
import { saveStoreWhatsapp } from "@/app/actions/store-edits";
import { requireStore } from "@/lib/store/context";
import { StoreProfileForm } from "./profile-form";

export default async function StoreProfilePage({ searchParams }: { searchParams: Promise<{ salvo?: string; whatsapp?: string; erro?: string }> }) {
  const { client, membership, storeId } = await requireStore();
  const canEdit = membership.role === "store_admin";
  const [{ data: store, error }, query] = await Promise.all([
    client.from("stores").select("id, name, legal_name, cnpj, phone, whatsapp, email, postal_code, address_line, address_number, address_complement, neighborhood, city, state").eq("id", storeId).maybeSingle(),
    searchParams,
  ]);
  if (error || !store) return <div className="page-content store-list-page store-profile"><div className="page-heading"><div><h1>Dados da loja</h1><p>Não foi possível carregar o cadastro. A edição fica indisponível até os dados serem consultados.</p></div></div><section className="detail-card" role="alert"><h2>Cadastro indisponível</h2><p>Tente novamente. Se o problema continuar, fale com o suporte.</p><div className="inline-actions"><RetryButton /><Link className="button-secondary" href="/loja/suporte#novo">Falar com o suporte</Link></div></section></div>;

  return <div className="page-content store-list-page store-profile">
      <div className="page-heading"><div><p className="eyebrow">Identidade da loja</p><h1>Dados da loja</h1><p>Dados cadastrais da loja, usados no contrato e no contato com o cliente. A cobrança, os boletos e o carnê são da CredMaisPay, com a marca dela.</p></div></div>
      {!canEdit && <div className="info-banner" role="status">Somente o responsável da loja pode alterar estes dados.</div>}
      {query.salvo && <div className="info-banner" role="status">Dados da loja salvos.</div>}
      {query.whatsapp && <div className="info-banner" role="status">WhatsApp da loja salvo.</div>}
      {query.erro === "whatsapp" && <div className="form-error mb-3" role="alert">Confira o WhatsApp: DDD e número, como (11) 99999-9999.</div>}
      <nav className="inline-actions" aria-label="Seções dos dados da loja"><Link className="button-secondary" href="#whatsapp">WhatsApp</Link><Link className="button-secondary" href="#identificacao">Identificação e contato</Link><Link className="button-secondary" href="#endereco">Endereço</Link></nav>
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
