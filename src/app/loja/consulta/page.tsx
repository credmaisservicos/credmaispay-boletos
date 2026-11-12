import { CpfLookup } from "@/components/store/cpf-lookup";
import { requireStoreCan } from "@/lib/store/context";
import Link from "next/link";

export default async function StoreCpfLookupPage() {
  await requireStoreCan("vender");
  return <div className="page-content store-list-page store-complete store-cpf ob-page lv-page">
    <div className="ob-hello om-rise"><div><p>Vendas</p><h1>Consultar CPF</h1></div></div>
    <p className="ob-quiet">Antes de preencher a ficha, veja se o cliente já compra no crediário, se tem algo em aberto ou em atraso.</p>
    <div className="ob-card ob-dark"><CpfLookup /></div>
    <nav className="lv-quicklinks" aria-label="Atalhos do balcão"><Link href="/loja/clientes">Buscar cliente cadastrado</Link><Link href="/loja/simulador">Simular parcelas</Link><Link href="/loja/consultas">Consulta de crédito</Link><Link href="/loja/suporte#novo">Pedir ajuda</Link></nav>
  </div>;
}
