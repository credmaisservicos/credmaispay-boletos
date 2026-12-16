import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AdminAlert, AdminHeading, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { OperatorCustomerRegistrationForm, type CustomerRegistration } from "./operator-customer-registration-form";
import { cpfHref } from "@/lib/security/document-ref.mjs";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import "./operator-customer-registration.css";

export default async function OperatorEditCustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { client, membership } = await requireOperator();
  if (!operatorCan(membership.operator_role, "credit")) redirect("/acesso-negado");
  const [{ data: customer }, { data: locked, error }] = await Promise.all([
    client.from("customers").select("id,store_id,full_name,cpf,phone,email,birth_date,postal_code,address_line,address_number,address_complement,neighborhood,city,state,occupation,monthly_income_cents").eq("id", id).maybeSingle(),
    client.rpc("customer_contact_locked", { p_customer_id: id }),
  ]);
  if (!customer) notFound();
  const recoveryHref = operatorCan(membership.operator_role, "admin") ? `/operador/clientes/${id}/contatos` : undefined;
  return <AdminScreen width="readable">
    <AdminHeading title="Editar cadastro" description="A alteração vale somente para este cadastro. O CPF permanece fixo." actions={<Link className="a2-button" href={cpfHref(customer.cpf)}>Voltar à ficha</Link>} />
    {error && <AdminAlert tone="warning">Não foi possível verificar se os contatos estão protegidos. Por segurança, telefone e e-mail ficarão bloqueados.</AdminAlert>}
    <AdminPanel title={customer.full_name} description={`CPF ${customer.cpf}`}>
      <OperatorCustomerRegistrationForm customer={customer as CustomerRegistration} contactsLocked={Boolean(error) || locked !== false} recoveryHref={recoveryHref} />
    </AdminPanel>
  </AdminScreen>;
}
