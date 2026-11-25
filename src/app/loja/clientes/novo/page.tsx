import Link from "next/link";
import { CustomerRegistrationForm } from "@/components/customer-registration-form";
import { StoreCrumb } from "@/components/store/store-crumb";
import { requireStoreCan } from "@/lib/store/context";

export default async function NewCustomerPage({ searchParams }: { searchParams: Promise<{ nome?: string; telefone?: string }> }) {
  await requireStoreCan(["vender", "clientes"]);
  const { nome, telefone } = await searchParams;
  return <div className="page-content ob-page lv-page">
    <header className="ob-hello task-workspace is-compact om-rise">
      <div><StoreCrumb parent="Clientes" href="/loja/clientes">Cadastro</StoreCrumb><h1>Cadastrar cliente</h1><p>Preencha nome, CPF, telefone e e-mail. Depois de salvar, você poderá abrir uma solicitação pela ficha.</p></div>
      <div className="ob-acts"><Link className="ob-btn" href="/loja/clientes/importar">Importar vários clientes</Link></div>
    </header>
    <section className="ob-card task-workspace is-compact om-rise"><CustomerRegistrationForm prefill={{ full_name: nome?.slice(0, 180), phone: telefone?.slice(0, 18) }} /></section>
  </div>;
}
