import Link from "next/link";
import { CustomerRegistrationForm } from "@/components/customer-registration-form";
import { requireStoreCan } from "@/lib/store/context";
export default async function NewCustomerPage() {
  await requireStoreCan("vender");
  return <div className="page-content"><div className="page-heading"><div><p className="eyebrow">Clientes</p><h1>Cadastrar cliente</h1><p>Salve o cadastro sem abrir uma proposta de crédito.</p></div><Link className="button-secondary" href="/loja/clientes">Voltar aos clientes</Link></div><section className="detail-card"><CustomerRegistrationForm/></section></div>;
}
