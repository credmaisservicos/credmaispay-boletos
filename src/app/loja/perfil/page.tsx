import { MessageCircle } from "lucide-react";
import { saveStoreWhatsapp } from "@/app/actions/store-edits";
import { requireStore } from "@/lib/store/context";
import { StoreProfileForm } from "./profile-form";

export default async function StoreProfilePage({ searchParams }: { searchParams: Promise<{ salvo?: string; whatsapp?: string; erro?: string }> }) {
  const { client, membership, storeId } = await requireStore();
  const canEdit = membership.role === "store_admin";
  const [{ data: store }, query] = await Promise.all([
    client.from("stores").select("id, name, legal_name, cnpj, phone, whatsapp, email, postal_code, address_line, address_number, address_complement, neighborhood, city, state").eq("id", storeId).maybeSingle(),
    searchParams,
  ]);
  if (!store) return null;

  return <div className="page-content">
      <div className="page-heading"><div><p className="eyebrow">Identidade da loja</p><h1>Dados da loja</h1><p>Dados cadastrais da loja, usados no contrato e no contato com o cliente. A cobrança, os boletos e o carnê são da CredMaisPay, com a marca dela.</p></div></div>
      {!canEdit && <div className="info-banner" role="status">Somente o responsável da loja pode alterar estes dados.</div>}
      {query.salvo && <div className="info-banner" role="status">Dados da loja salvos.</div>}
      {query.whatsapp && <div className="info-banner" role="status">WhatsApp da loja salvo.</div>}
      {query.erro === "whatsapp" && <div className="form-error mb-3" role="alert">Confira o WhatsApp: DDD e número, como (11) 99999-9999.</div>}
      <section className="detail-card mb-3">
        <div className="form-panel-heading"><span className="form-step"><MessageCircle size={15} /></span><div><h2>WhatsApp da loja</h2><p>Aparece no botão “Falar com a loja” da ficha online e do simulador público. Sem ele, o botão usa o telefone.</p></div></div>
        <form action={saveStoreWhatsapp} className="target-form">
          <label className="screen-reader-only" htmlFor="store-whatsapp">WhatsApp</label>
          <input id="store-whatsapp" name="whatsapp" type="tel" inputMode="tel" placeholder="(11) 99999-9999" defaultValue={store.whatsapp ?? ""} disabled={!canEdit} />
          {canEdit && <button className="button-secondary" type="submit">Salvar</button>}
        </form>
      </section>

      <StoreProfileForm canEdit={canEdit} store={{
        name: store.name, legal_name: store.legal_name ?? "", cnpj: store.cnpj ?? "", phone: store.phone ?? "", email: store.email ?? "",
        postal_code: store.postal_code ?? "", address_line: store.address_line ?? "", address_number: store.address_number ?? "",
        address_complement: store.address_complement ?? "", neighborhood: store.neighborhood ?? "", city: store.city ?? "", state: store.state ?? "",
      }} />
    </div>;
}
