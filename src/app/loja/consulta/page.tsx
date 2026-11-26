import { CpfLookup } from "@/components/store/cpf-lookup";
import { StoreCrumb } from "@/components/store/store-crumb";
import { requireStoreCan } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import Link from "next/link";
import styles from "./consulta.module.css";

export default async function StoreCpfLookupPage() {
  const { membership } = await requireStoreCan(["clientes_ler", "propostas_criar"]);
  const canConsult = storeCan(membership, "consultas_fazer");
  return <div className={`page-content store-list-page store-complete store-cpf ob-page lv-page ${styles.page}`}>
    <header className="ob-hello">
      <div><StoreCrumb parent="Clientes" href="/loja/clientes">Buscar cliente pelo CPF</StoreCrumb><h1>Buscar cliente pelo CPF</h1><p>Busca gratuita no crediário da CredMaisPay. Confira o cadastro e o histórico do cliente.</p></div>
      <div className="ob-acts"><Link className="ob-btn" href="/loja/simulador">Simular parcelas</Link><Link className="ob-btn" href="/loja/suporte?novo=1#novo">Pedir ajuda</Link></div>
    </header>
    <div className="lv-split">
      <div className={styles.lookup}><CpfLookup allowPaidConsultation={canConsult} /></div>
      <div className="grid min-w-0 gap-3">
        <section className="ob-card" aria-labelledby="cpf-shows-title">
          <div className="ob-head"><h2 id="cpf-shows-title">Antes de abrir uma solicitação</h2></div>
          <p className="ob-quiet">Confira compras, parcelas em atraso e restrições na CredMaisPay. Se já houver uma solicitação em análise, acompanhe o andamento antes de abrir outra.</p>
          <div className="ob-acts"><Link className="ob-btn" href="/loja/solicitacoes">Ver solicitações</Link></div>
        </section>
        <section className="ob-card" aria-labelledby="cpf-bureau-title">
          <div className="ob-head"><h2 id="cpf-bureau-title">Consulta de crédito (bureau)</h2></div>
          <p className="ob-quiet">Consulte dados externos de CPF ou CNPJ. O valor dos itens consultados sai do saldo da loja.</p>
          {canConsult && <div className={`ob-acts ${styles.paidEntry}`}><Link className="ob-btn" href="/loja/consultas">Abrir consulta de crédito</Link></div>}
        </section>
      </div>
    </div>
  </div>;
}
