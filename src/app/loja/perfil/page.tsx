import Image from "next/image";
import { Building2, Store } from "lucide-react";
import { saveStoreBillingProfile } from "@/app/actions/applications";
import { requireStore } from "@/lib/store/context";

export default async function StoreProfilePage({ searchParams }: { searchParams: Promise<{ erro?: string; salvo?: string }> }) {
  const { client, membership, storeId } = await requireStore();
  const canEdit = membership.role === "store_admin";
  const [{ data: store }, query] = await Promise.all([
    client.from("stores").select("id, name, legal_name, cnpj, phone, email, postal_code, address_line, address_number, address_complement, neighborhood, city, state, logo_path").eq("id", storeId).maybeSingle(),
    searchParams,
  ]);
  if (!store) return null;
  const logoUrl = store.logo_path ? client.storage.from("store-logos").getPublicUrl(store.logo_path).data.publicUrl : null;

  return <div className="page-content">
      <div className="page-heading"><div><p className="eyebrow">Identidade da loja</p><h1>Dados da loja</h1><p>Essas informações identificam sua loja no carnê entregue ao cliente.</p></div></div>
      {!canEdit && <div className="info-banner" role="status">Somente o responsável da loja pode alterar estes dados.</div>}
      {query.salvo && <div className="info-banner" role="status">Dados da loja salvos. Os próximos carnês mostrarão as informações atualizadas.</div>}
      {query.erro === "dados" && <div className="form-error mb-4" role="alert">Confira os dados preenchidos, o e-mail, o CNPJ e a UF.</div>}
      {query.erro === "logo" && <div className="form-error mb-4" role="alert">A logo deve ser PNG, JPG ou WebP e ter até 2 MB.</div>}
      {query.erro === "salvar" && <div className="form-error mb-4" role="alert">Não foi possível salvar os dados da loja. Tente novamente.</div>}

      <form action={saveStoreBillingProfile} className="store-profile-form">
        <section className="detail-card store-brand-card">
          <div className="form-panel-heading"><span className="form-step"><Store size={15} /></span><div><h2>Marca da loja</h2><p>Use uma imagem quadrada ou horizontal, em PNG, JPG ou WebP.</p></div></div>
          <div className="store-logo-row">
            <div className="store-logo-preview">{logoUrl ? <Image src={logoUrl} alt={`Logo de ${store.name}`} width={160} height={100} unoptimized /> : <Building2 size={30} />}</div>
            <div className="form-field"><label htmlFor="store-logo">Logo que aparece no carnê</label><input id="store-logo" name="logo" type="file" accept="image/png,image/jpeg,image/webp" disabled={!canEdit} /><small>Até 2 MB. A imagem será pública para aparecer no documento do cliente.</small></div>
          </div>
        </section>

        <section className="detail-card">
          <div className="form-panel-heading"><span className="form-step">01</span><div><h2>Identificação e contato</h2><p>O nome comercial já cadastrado é mostrado no carnê.</p></div></div>
          <div className="form-grid">
            <div className="form-field"><label htmlFor="store-trade-name">Nome comercial</label><input id="store-trade-name" value={store.name} readOnly /></div>
            <div className="form-field"><label htmlFor="legal-name">Razão social</label><input id="legal-name" name="legal_name" defaultValue={store.legal_name ?? ""} maxLength={180} placeholder="Razão social da empresa" readOnly={!canEdit} /></div>
            <div className="form-field"><label htmlFor="cnpj">CNPJ</label><input id="cnpj" name="cnpj" defaultValue={store.cnpj ?? ""} inputMode="numeric" maxLength={18} placeholder="00.000.000/0000-00" readOnly={!canEdit} /></div>
            <div className="form-field"><label htmlFor="store-phone">Telefone</label><input id="store-phone" name="phone" type="tel" defaultValue={store.phone ?? ""} maxLength={30} placeholder="(00) 00000-0000" readOnly={!canEdit} /></div>
            <div className="form-field"><label htmlFor="store-email">E-mail</label><input id="store-email" name="email" type="email" defaultValue={store.email ?? ""} maxLength={254} placeholder="contato@sualoja.com.br" readOnly={!canEdit} /></div>
          </div>
        </section>

        <section className="detail-card">
          <div className="form-panel-heading"><span className="form-step">02</span><div><h2>Endereço da loja</h2><p>O endereço completo pode ser exibido junto à identificação da empresa.</p></div></div>
          <div className="form-grid-address">
            <div className="form-field"><label htmlFor="store-postal-code">CEP</label><input id="store-postal-code" name="postal_code" defaultValue={store.postal_code ?? ""} maxLength={12} readOnly={!canEdit} /></div>
            <div className="form-field"><label htmlFor="store-address">Endereço</label><input id="store-address" name="address_line" defaultValue={store.address_line ?? ""} maxLength={180} readOnly={!canEdit} /></div>
            <div className="form-field"><label htmlFor="store-number">Número</label><input id="store-number" name="address_number" defaultValue={store.address_number ?? ""} maxLength={30} readOnly={!canEdit} /></div>
            <div className="form-field"><label htmlFor="store-complement">Complemento</label><input id="store-complement" name="address_complement" defaultValue={store.address_complement ?? ""} maxLength={100} readOnly={!canEdit} /></div>
            <div className="form-field"><label htmlFor="store-neighborhood">Bairro</label><input id="store-neighborhood" name="neighborhood" defaultValue={store.neighborhood ?? ""} maxLength={100} readOnly={!canEdit} /></div>
            <div className="form-field"><label htmlFor="store-city">Cidade</label><input id="store-city" name="city" defaultValue={store.city ?? ""} maxLength={100} readOnly={!canEdit} /></div>
            <div className="form-field"><label htmlFor="store-state">UF</label><input id="store-state" name="state" defaultValue={store.state ?? ""} maxLength={2} autoCapitalize="characters" placeholder="SP" readOnly={!canEdit} /></div>
          </div>
        </section>
        {canEdit && <div className="form-submit-row"><button className="button-primary" type="submit">Salvar dados da loja</button></div>}
      </form>
    </div>;
}
