import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { StoreRegistrationForm } from "@/components/store-registration-form";
import { requireOperatorPermission } from "@/lib/operator/context";
import { registrationValues, STORE_REGISTRATION_COLUMNS, type StoreRegistrationRow } from "@/lib/store/registration";

export default async function EditStoreRegistrationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { client } = await requireOperatorPermission("admin");
  const { data: store } = await client.from("stores").select(STORE_REGISTRATION_COLUMNS).eq("id", id).maybeSingle();
  if (!store) notFound();
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Gestão de lojas · {store.slug}</p><h1>Cadastro de {store.name}</h1><p>Atualize os dados da loja. As alterações ficam na auditoria.</p></div>
      <Link href={`/operador/lojas/${id}`} className="button-secondary"><ArrowLeft size={14} /> Voltar à loja</Link></div>
    <StoreRegistrationForm mode="edit" storeId={id} initial={registrationValues(store as unknown as StoreRegistrationRow)} />
  </div>;
}
