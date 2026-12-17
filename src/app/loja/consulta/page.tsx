import { PageHeader } from "@/components/chronicle/page-header";
import "../clientes/customer-module.css";
import { CpfLookup } from "@/components/store/cpf-lookup";
import { StoreCrumb } from "@/components/store/store-crumb";
import { requireStoreCan } from "@/lib/store/context";
import Link from "next/link";
import styles from "./consulta.module.css";

export default async function StoreCpfLookupPage() {
  await requireStoreCan(["clientes_ler", "propostas_criar"]);
  return <div className={`chronicle-page customers-module store-list-page store-complete store-cpf lv-page ${styles.page}`}>
    <PageHeader title="Buscar cliente pelo CPF" description="Consulte o cadastro e o histórico interno do cliente."
      lead={<StoreCrumb parent="Clientes" href="/loja/clientes">Consultar CPF</StoreCrumb>} />
    <div className="customer-split">
      <div className={styles.lookup}><CpfLookup /></div>
      <div className="grid min-w-0 gap-3">
        <section className="chronicle-widget" aria-labelledby="cpf-shows-title">
          <div className="chronicle-widget-header"><h2 id="cpf-shows-title">Antes de abrir uma solicitação</h2></div>
          <p className="ob-quiet">Confira compras, parcelas em atraso e restrições na CredCompras. Se já houver uma solicitação em análise, acompanhe o andamento antes de abrir outra.</p>
          <div className="chronicle-header-actions"><Link className="chronicle-button" href="/loja/solicitacoes">Ver solicitações</Link></div>
        </section>
      </div>
    </div>
  </div>;
}
