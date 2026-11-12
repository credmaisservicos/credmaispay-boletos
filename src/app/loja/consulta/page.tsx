import { CpfLookup } from "@/components/store/cpf-lookup";
import { requireStoreCan } from "@/lib/store/context";
import Link from "next/link";

export default async function StoreCpfLookupPage() {
  await requireStoreCan("vender");
  return <div className="page-content store-list-page store-complete store-cpf ob-page lv-page">
    <div className="ob-hello"><div><p>No balcão, antes da ficha · grátis, sem consulta a birô</p><h1>Consultar CPF</h1></div></div>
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
        <p className="ob-quiet">Informação de apoio. A decisão de crédito é sempre do analista da CredMaisPay.</p>
      </section>
    </div>
    <nav className="lv-quicklinks" aria-label="Atalhos do balcão"><Link href="/loja/clientes">Buscar cliente cadastrado</Link><Link href="/loja/simulador">Simular parcelas</Link><Link href="/loja/consultas">Consulta de crédito</Link><Link href="/loja/suporte#novo">Pedir ajuda</Link></nav>
  </div>;
}
