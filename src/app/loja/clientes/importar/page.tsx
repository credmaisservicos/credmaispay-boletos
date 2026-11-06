import { requireStoreCan } from "@/lib/store/context";
import { CustomerImport } from "./customer-import";

/** Imports the store's existing customers from a spreadsheet. */
export default async function ImportCustomersPage() {
  await requireStoreCan("vender");
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Clientes</p><h1>Importar clientes</h1><p>Traga sua carteira de clientes de uma planilha (CSV) com as colunas <strong>nome</strong>, <strong>cpf</strong>, <strong>telefone</strong> e, se tiver, <strong>email</strong> e <strong>nascimento</strong>. CPFs que já existem na loja são ignorados.</p></div></div>
    <CustomerImport />
  </div>;
}
