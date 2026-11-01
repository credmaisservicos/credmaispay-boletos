import { requireStore } from "@/lib/store/context";
import { StoreProfileForm } from "./profile-form";

export default async function StoreProfilePage({ searchParams }: { searchParams: Promise<{ salvo?: string }> }) {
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

      <StoreProfileForm canEdit={canEdit} logoUrl={logoUrl} store={{
        name: store.name, legal_name: store.legal_name ?? "", cnpj: store.cnpj ?? "", phone: store.phone ?? "", email: store.email ?? "",
        postal_code: store.postal_code ?? "", address_line: store.address_line ?? "", address_number: store.address_number ?? "",
        address_complement: store.address_complement ?? "", neighborhood: store.neighborhood ?? "", city: store.city ?? "", state: store.state ?? "",
      }} />
    </div>;
}
