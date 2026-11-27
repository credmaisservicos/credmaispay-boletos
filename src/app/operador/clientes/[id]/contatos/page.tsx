import { cpfHref } from "@/lib/security/document-ref.mjs";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireRole } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { CustomerContactVerification } from "@/components/customer-contact-verification";
import { CustomerContactHistory } from "@/components/customer-contact-history";
import type { CustomerContactInfo } from "@/lib/customer/contact-verification";
import { usableCustomerEmail } from "@/lib/customer/email";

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
  return <div className="page-content ob-page">
    <header className="ob-hello"><div><p>{customer.full_name} · CPF final {customer.cpf.slice(-4)}. O CPF identifica o acesso em todas as lojas.</p><h1>Recuperar contato de acesso</h1></div><div className="ob-acts"><Link className="ob-btn" href={cpfHref(customer.cpf)}>Voltar à ficha</Link></div></header>
    <section className="ob-card"><h2>Contatos atuais</h2><p>Telefone: {info?.phone ?? customer.phone} · E-mail: {usableCustomerEmail(info ? info.email : customer.email) ?? "Sem e-mail cadastrado"}</p>
      <p className="form-microcopy">O sistema tenta avisar o contato antigo sobre a recuperação. Confira a identidade antes de iniciar. O histórico guarda autoria, motivo, método e referência da prova para auditoria.</p>
      {info ? <CustomerContactVerification customerId={id} active={active} /> : <p className="form-error" role="alert">Não foi possível carregar as autorizações. Atualize a página; nenhuma recuperação foi iniciada.</p>}
      {info && <CustomerContactHistory history={info.history} operator />}
    </section>
  </div>;
}
