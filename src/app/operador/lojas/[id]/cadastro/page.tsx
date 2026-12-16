import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { notFound } from "next/navigation";
import { AdminAlert, AdminHeading, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { requireOperatorPermission } from "@/lib/operator/context";
import { operatorStoreHref, storeDirectoryQuery } from "@/lib/operator/store-directory.mjs";
import { registrationMissing, STORE_REGISTRATION_COLUMNS, type StoreRegistrationRow } from "@/lib/store/registration";
import { OperatorStoreRegistrationForm } from "./operator-store-registration-form";
import "./operator-store-registration.css";

export default async function EditStoreRegistrationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ voltar?: string }> }) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const voltar = storeDirectoryQuery(query.voltar);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { client } = await requireOperatorPermission("admin");
  const { data: store } = await client.from("stores").select(STORE_REGISTRATION_COLUMNS).eq("id", id).maybeSingle();
  if (!store) notFound();
  const row = store as unknown as StoreRegistrationRow;
  const missing = registrationMissing(row);
  return <AdminScreen>
    <AdminHeading eyebrow={`Lojas · ${store.slug}`} title={`Cadastro de ${store.name}`} description="Atualize os dados fiscais, de contato e endereço da loja." actions={<Link href={operatorStoreHref(id, { voltar })} className="a2-button is-secondary"><ArrowLeft size={15} aria-hidden="true" /> Voltar à loja</Link>} />
    <div className="osc-layout">
      <main id="campos-cadastro" tabIndex={-1}><OperatorStoreRegistrationForm storeId={id} voltar={voltar ?? ""} initial={row} /></main>
      <aside className="osc-aside" aria-label="Situação do cadastro"><AdminPanel title={missing.length ? "Dados pendentes" : "Cadastro completo"} description={missing.length ? `${missing.length} campo(s) obrigatório(s) precisam de conferência.` : "Todos os dados obrigatórios estão preenchidos."}>
        {missing.length ? <ul className="osc-missing">{missing.map(item => <li key={item}>{item}</li>)}</ul> : <AdminAlert tone="success">Cadastro completo.</AdminAlert>}
        {missing.length > 0 && <a href="#campos-cadastro" className="a2-button is-secondary">Ir para os campos</a>}
        <p className="osc-note">Alterações registradas na auditoria. Confira os contatos para facilitar o suporte à loja.</p>
      </AdminPanel></aside>
    </div>
  </AdminScreen>;
}
