import Link from "next/link";
import { CustomerRegistrationForm } from "@/components/customer-registration-form";
import { requireStoreCan } from "@/lib/store/context";
export default async function NewCustomerPage({ searchParams }: { searchParams: Promise<{ nome?: string; telefone?: string }> }) {
  await requireStoreCan(["vender", "clientes"]);
  const { nome, telefone } = await searchParams;
  return <div className="page-content ob-page lv-page"><header className="ob-hello"><div><p>Clientes · salve o cadastro sem abrir uma proposta de crédito</p><h1>Cadastrar cliente</h1></div><div className="ob-acts"><Link className="ob-btn" href="/loja/clientes/importar">Importar planilha</Link><Link className="ob-btn" href="/loja/clientes">Voltar aos clientes</Link></div></header><section className="ob-card"><CustomerRegistrationForm prefill={{ full_name: nome?.slice(0, 180), phone: telefone?.slice(0, 18) }}/></section></div>;
}
