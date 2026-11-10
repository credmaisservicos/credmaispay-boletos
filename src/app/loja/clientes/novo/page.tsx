import Link from "next/link";
import { CustomerRegistrationForm } from "@/components/customer-registration-form";
import { requireStoreCan } from "@/lib/store/context";
export default async function NewCustomerPage({ searchParams }: { searchParams: Promise<{ nome?: string; telefone?: string }> }) {
  await requireStoreCan("vender");
  const { nome, telefone } = await searchParams;
  return <div className="page-content"><div className="page-heading"><div><p className="eyebrow">Clientes</p><h1>Cadastrar cliente</h1><p>Salve o cadastro sem abrir uma proposta de crédito.</p></div><Link className="button-secondary" href="/loja/clientes">Voltar aos clientes</Link></div><section className="detail-card"><CustomerRegistrationForm prefill={{ full_name: nome?.slice(0, 180), phone: telefone?.slice(0, 18) }}/></section></div>;
}
