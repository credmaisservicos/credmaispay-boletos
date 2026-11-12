import Link from "next/link";
import { notFound } from "next/navigation";
import { CustomerRegistrationForm, type CustomerRegistration } from "@/components/customer-registration-form";
import { requireStoreCan } from "@/lib/store/context";
export default async function EditCustomerPage({params}:{params:Promise<{id:string}>}) {
  const {id}=await params; if(!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const {client,storeId}=await requireStoreCan(["vender", "clientes"]);
  const [{data:customer},{data:locked,error}]=await Promise.all([
    client.from("customers").select("id,store_id,full_name,cpf,phone,email,birth_date,postal_code,address_line,address_number,address_complement,neighborhood,city,state,occupation,monthly_income_cents").eq("id",id).eq("store_id",storeId).maybeSingle(),
    client.rpc("customer_contact_locked",{p_customer_id:id}),
  ]);
  if(!customer) notFound();
  return <div className="page-content ob-page lv-page"><header className="ob-hello"><div><p>Cliente · dados em análise permanecem protegidos até a decisão ou a venda</p><h1>Editar cadastro de {customer.full_name.split(" ")[0]}</h1></div><div className="ob-acts"><Link className="ob-btn" href={`/loja/clientes/${id}`}>Voltar à ficha</Link></div></header><section className="ob-card"><CustomerRegistrationForm customer={customer as CustomerRegistration} contactsLocked={Boolean(error)||locked!==false}/></section></div>;
}
