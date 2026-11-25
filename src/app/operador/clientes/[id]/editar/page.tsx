import { cpfHref } from "@/lib/security/document-ref.mjs";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CustomerRegistrationForm, type CustomerRegistration } from "@/components/customer-registration-form";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
export default async function OperatorEditCustomerPage({params}:{params:Promise<{id:string}>}) {
  const {id}=await params; if(!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const {client,membership}=await requireOperator();
  if(!operatorCan(membership.operator_role,"credit")) redirect("/acesso-negado");
  const [{data:customer},{data:locked,error}]=await Promise.all([
    client.from("customers").select("id,store_id,full_name,cpf,phone,email,birth_date,postal_code,address_line,address_number,address_complement,neighborhood,city,state,occupation,monthly_income_cents").eq("id",id).maybeSingle(),
    client.rpc("customer_contact_locked",{p_customer_id:id}),
  ]);
  if(!customer) notFound();
  return <div className="page-content ob-page"><header className="ob-hello task-workspace is-compact"><div><p>A alteração pertence somente a este cadastro. O CPF permanece fixo.</p><h1>Editar cadastro da loja</h1></div><div className="ob-acts"><Link className="ob-btn" href={cpfHref(customer.cpf)}>Voltar à ficha</Link></div></header><section className="ob-card task-workspace is-compact"><CustomerRegistrationForm customer={customer as CustomerRegistration} contactsLocked={Boolean(error)||locked!==false} recoveryHref={operatorCan(membership.operator_role,"admin") ? `/operador/clientes/${id}/contatos` : undefined}/></section></div>;
}
