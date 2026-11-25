import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { StoreRegistrationForm } from "@/components/store-registration-form";
import { requireOperatorPermission } from "@/lib/operator/context";
import { operatorStoreHref, storeDirectoryQuery } from "@/lib/operator/store-directory.mjs";
import { registrationMissing, registrationValues, STORE_REGISTRATION_COLUMNS, type StoreRegistrationRow } from "@/lib/store/registration";
import "../../nova/nova.css";

export default async function EditStoreRegistrationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ voltar?: string }> }) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const voltar = storeDirectoryQuery(query.voltar);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { client } = await requireOperatorPermission("admin");
  const { data: store } = await client.from("stores").select(STORE_REGISTRATION_COLUMNS).eq("id", id).maybeSingle();
  if (!store) notFound();
  const row = store as unknown as StoreRegistrationRow;
  const missing = registrationMissing(row);
  return <div className="page-content ob-page nv-page">
    <header className="ob-hello task-workspace">
      <div><p>Lojas · {store.slug}</p><h1>Cadastro de {store.name}</h1></div>
      <div className="ob-acts"><Link href={operatorStoreHref(id, { voltar })} className="ob-btn"><ArrowLeft size={14} aria-hidden="true" /> Voltar à loja</Link></div>
    </header>
    <div className="task-workspace">
      <div className="task-split">
        <div id="campos-cadastro" tabIndex={-1} className="nv-main scroll-mt-28"><StoreRegistrationForm mode="edit" storeId={id} voltar={voltar} initial={registrationValues(row)} /></div>
        <aside className="nv-side" aria-label="Situação do cadastro">
          <section className="ob-card ob-dark">
            <h2>{missing.length ? "O que falta" : "Cadastro completo"}</h2>
            {missing.length ? <ul className="nv-missing">{missing.map((item) => <li key={item}>{item}</li>)}</ul> : <p className="ob-quiet">Todos os dados obrigatórios estão preenchidos.</p>}
            {missing.length > 0 && <a className="ob-btn" href="#campos-cadastro">Conferir os campos do cadastro</a>}
            <p className="ob-quiet">As alterações ficam na auditoria. Dados de contato corretos permitem ligar ou chamar o responsável direto da ficha da loja.</p>
          </section>
        </aside>
      </div>
    </div>
  </div>;
}
