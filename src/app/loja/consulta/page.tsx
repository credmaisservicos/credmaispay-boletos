import { CpfLookup } from "@/components/store/cpf-lookup";
import { requireStoreCan } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import Link from "next/link";

export default async function StoreCpfLookupPage() {
  const { membership } = await requireStoreCan("vender");
  return <div className="page-content store-list-page store-complete store-cpf ob-page lv-page">
    <div className="ob-hello"><div><p>No balcão, antes da ficha · grátis, sem consulta a birô</p><h1>Consultar CPF</h1></div><div className="ob-acts"><Link className="ob-btn" href="/loja/clientes">Clientes</Link>{storeCan(membership, "consultas") && <Link className="ob-btn" href="/loja/consultas">Consulta de crédito paga</Link>}</div></div>
    <p className="ob-quiet">Digite o CPF e veja, sem custo, o histórico do cliente no crediário da CredMaisPay. Use antes de abrir a ficha para não enviar a mesma solicitação duas vezes.</p>
    <div className="lv-split">
      <div className="ob-card ob-dark"><CpfLookup /></div>
      <section className="ob-card" aria-labelledby="cpf-shows-title">
        <div className="ob-head"><h2 id="cpf-shows-title">O que a consulta mostra</h2></div>
        <ul className="ob-list om-stagger">{[
          ["1", "Se o CPF já compra no crediário", "Compras ativas e quitadas na CredMaisPay"],
          ["2", "O que está em aberto", "Valor em aberto e parcelas pagas"],
          ["3", "Atraso e restrição", "Parcelas em atraso, dias de atraso e restrição"],
          ["4", "Solicitações em análise", "Para não enviar a mesma ficha duas vezes"],
        ].map(([n, title, note]) => <li key={n}><div><span className="ob-ico">{n}</span><span className="ob-txt"><strong>{title}</strong><small>{note}</small></span></div></li>)}</ul>
        <h3 className="mt-3 text-sm font-bold">O que ela não faz</h3>
        <p className="ob-quiet">Não consulta birôs nem usa o saldo de consultas. Para isso, use a consulta de crédito paga.</p>
        <p className="ob-quiet">Informação de apoio. A decisão de crédito é sempre do analista da CredMaisPay.</p>
      </section>
    </div>
    <nav className="lv-quicklinks" aria-label="Atalhos do balcão"><Link href="/loja/clientes">Buscar cliente cadastrado</Link><Link href="/loja/simulador">Simular parcelas</Link><Link href="/loja/consultas">Consulta de crédito</Link><Link href="/loja/suporte#novo">Pedir ajuda</Link></nav>
  </div>;
}
