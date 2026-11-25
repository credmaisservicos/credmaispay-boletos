import { notFound } from "next/navigation";
import { CustomerRegistrationForm, type CustomerRegistration } from "@/components/customer-registration-form";
import { StoreCrumb } from "@/components/store/store-crumb";
import { ErrorNote } from "@/components/ui";
import { requireStoreCan } from "@/lib/store/context";

export default async function EditCustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { client, storeId } = await requireStoreCan(["vender", "clientes"]);
  const [{ data: customer, error: customerError }, { data: locked, error: lockError }] = await Promise.all([
    client.from("customers").select("id,store_id,full_name,cpf,phone,email,birth_date,postal_code,address_line,address_number,address_complement,neighborhood,city,state,occupation,monthly_income_cents").eq("id", id).eq("store_id", storeId).maybeSingle(),
    client.rpc("customer_contact_locked", { p_customer_id: id }),
  ]);
  if (!customer && !customerError) notFound();
  return <div className="page-content ob-page lv-page">
    <header className="ob-hello task-workspace is-compact om-rise"><div><StoreCrumb parent="Ficha do cliente" href={`/loja/clientes/${id}`}>Edição</StoreCrumb><h1>Editar cadastro</h1>{customer && <p>{customer.full_name}</p>}</div></header>
    {customerError || !customer ? <ErrorNote retry>Não foi possível carregar o cadastro.</ErrorNote> : <section className="ob-card task-workspace is-compact">
      {lockError && <ErrorNote retry>Não foi possível conferir o bloqueio dos contatos. Telefone e e-mail ficam protegidos.</ErrorNote>}
      <CustomerRegistrationForm customer={customer as CustomerRegistration} contactsLocked={Boolean(lockError) || locked !== false} />
    </section>}
  </div>;
}
