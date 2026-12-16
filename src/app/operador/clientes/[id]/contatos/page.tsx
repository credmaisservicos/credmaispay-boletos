import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AdminAlert, AdminHeading, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { OperatorCustomerContactControls, OperatorCustomerContactHistory } from "./operator-customer-contact-controls";
import type { CustomerContactInfo } from "@/lib/customer/contact-verification";
import { usableCustomerEmail } from "@/lib/customer/email";
import { cpfHref } from "@/lib/security/document-ref.mjs";
import { requireRole } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import "./operator-customer-contacts.css";

export default async function CustomerContactRecoveryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { client, membership } = await requireRole(["operator"]);
  if (!operatorCan(membership.operator_role, "admin")) redirect("/acesso-negado");
  const [{ data: customer }, { data, error }] = await Promise.all([
    client.from("customers").select("id,full_name,cpf,phone,email").eq("id", id).maybeSingle(),
    client.rpc("operator_customer_contact_info", { p_customer_id: id }),
  ]);
  if (!customer) notFound();
  const info = !error ? data as CustomerContactInfo | null : null;
  const active = info?.history.find((change) => change.status === "active" && !change.expired);
  const email = usableCustomerEmail(info ? info.email : customer.email);
  return <AdminScreen width="readable">
    <AdminHeading title="Recuperar contato de acesso" description={`${customer.full_name} · CPF final ${customer.cpf.slice(-4)}. O CPF identifica o acesso em todas as lojas.`} actions={<Link className="a2-button" href={cpfHref(customer.cpf)}>Voltar à ficha</Link>} />
    <AdminPanel title="Contatos atuais" description="Confira a identidade do titular antes de iniciar a recuperação.">
      <dl className="a2-contact-current"><div><dt>Telefone</dt><dd>{info?.phone ?? customer.phone}</dd></div><div><dt>E-mail</dt><dd>{email ?? "Sem e-mail cadastrado"}</dd></div></dl>
      <AdminAlert tone="warning">A recuperação tenta avisar o contato antigo. O cliente confirma a posse do contato novo pelo link recebido; não solicite códigos ao cliente. O histórico registra autor, motivo, método e referência da prova.</AdminAlert>
      {info ? <OperatorCustomerContactControls customerId={id} active={active} /> : <AdminAlert tone="danger">Não foi possível carregar as autorizações. Nenhuma recuperação foi iniciada. Atualize a página para tentar novamente.</AdminAlert>}
    </AdminPanel>
    {info && <AdminPanel title="Histórico de alterações" description="Registro de pedidos e verificações anteriores."><OperatorCustomerContactHistory history={info.history} /></AdminPanel>}
  </AdminScreen>;
}
