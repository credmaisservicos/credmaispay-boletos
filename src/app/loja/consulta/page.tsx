import { CpfLookup } from "@/components/store/cpf-lookup";
import { StoreCrumb } from "@/components/store/store-crumb";
import { requireStoreCan } from "@/lib/store/context";
import Link from "next/link";
import styles from "./consulta.module.css";

export default async function StoreCpfLookupPage() {
  await requireStoreCan(["clientes_ler", "propostas_criar"]);
  return <div className={`page-content store-list-page store-complete store-cpf ob-page lv-page ${styles.page}`}>
    <header className="ob-hello">
      <div><StoreCrumb parent="Clientes" href="/loja/clientes">Buscar cliente pelo CPF</StoreCrumb><h1>Buscar cliente pelo CPF</h1><p>Busca gratuita no crediário da CredMaisPay. Confira o cadastro e o histórico do cliente.</p></div>
    </header>
    <div className="lv-split">
      <div className={styles.lookup}><CpfLookup /></div>
      <div className="grid min-w-0 gap-3">
        <section className="ob-card" aria-labelledby="cpf-shows-title">
          <div className="ob-head"><h2 id="cpf-shows-title">Antes de abrir uma solicitação</h2></div>
          <p className="ob-quiet">Confira compras, parcelas em atraso e restrições na CredMaisPay. Se já houver uma solicitação em análise, acompanhe o andamento antes de abrir outra.</p>
          <div className="ob-acts"><Link className="ob-btn" href="/loja/solicitacoes">Ver solicitações</Link></div>
        </section>
      </div>
    </div>
  </div>;
}
