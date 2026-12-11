import { PageHeader } from "@/components/chronicle/page-header";
import Link from "next/link";
import { CustomerRegistrationForm } from "@/components/customer-registration-form";
import { StoreCrumb } from "@/components/store/store-crumb";
import { requireStoreCan } from "@/lib/store/context";

export default async function NewCustomerPage({ searchParams }: { searchParams: Promise<{ nome?: string; telefone?: string }> }) {
  await requireStoreCan("clientes_editar");
  const { nome, telefone } = await searchParams;
  return <div className="chronicle-page customers-module">
    <PageHeader title="Cadastrar cliente" lead={<StoreCrumb parent="Clientes" href="/loja/clientes">Cadastro</StoreCrumb>}
      actions={<Link className="chronicle-button" href="/loja/clientes/importar">Importar vários clientes</Link>} />
    <section className="customer-editor"><CustomerRegistrationForm prefill={{ full_name: nome?.slice(0, 180), phone: telefone?.slice(0, 18) }} /></section>
  </div>;
}
