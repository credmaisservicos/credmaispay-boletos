import { StoreCrumb } from "@/components/store/store-crumb";
import { requireStoreCan } from "@/lib/store/context";
import { CustomerImport } from "./customer-import";
import "./importar.css";

/** Imports the store's existing customers from a spreadsheet. */
export default async function ImportCustomersPage() {
  await requireStoreCan(["vender", "clientes"]);
  return <div className="page-content ob-page lv-page">
    <header className="ob-hello om-rise"><div><StoreCrumb parent="Clientes" href="/loja/clientes">Importação</StoreCrumb><h1>Importar clientes</h1><p>Selecione uma planilha CSV e confira os cadastros antes de importar.</p></div></header>
    <div className="om-rise"><CustomerImport /></div>
  </div>;
}
