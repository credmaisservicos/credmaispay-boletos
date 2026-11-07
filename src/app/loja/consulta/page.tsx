import { CpfLookup } from "@/components/store/cpf-lookup";
import { requireStoreCan } from "@/lib/store/context";
import Link from "next/link";

export default async function StoreCpfLookupPage() {
  await requireStoreCan("vender");
  return <div className="page-content store-list-page store-complete store-cpf">
    <div className="page-heading"><div><p className="eyebrow">Área da loja</p><h1>Consultar CPF</h1><p>Antes de preencher a ficha, veja se o cliente já compra no crediário, se tem algo em aberto ou em atraso.</p></div></div>
    <CpfLookup />
    <div className="inline-actions"><Link className="button-secondary" href="/loja/clientes">Buscar cliente cadastrado</Link><Link className="button-secondary" href="/loja/simulador">Simular parcelas</Link><Link className="button-secondary" href="/loja/suporte#novo">Pedir ajuda</Link></div>
  </div>;
}
