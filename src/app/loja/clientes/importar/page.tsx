import { BulkImportRecent } from "@/components/store/bulk-import-recent";
import { StoreCrumb } from "@/components/store/store-crumb";
import { requireStoreCan } from "@/lib/store/context";
import { CustomerImport } from "./customer-import";
import "./importar.css";

/** Imports the store's existing customers from a spreadsheet. */
export default async function ImportCustomersPage() {
  const context = await requireStoreCan("clientes_importar");
  const { storeId, storeName } = context;
  return <div className="page-content ob-page lv-page">
    <header className="ob-hello om-rise"><div><StoreCrumb parent="Clientes" href="/loja/clientes">Importação</StoreCrumb><h1>Importar clientes</h1><p>{storeName}</p></div></header>
    <div className="om-rise"><CustomerImport key={storeId} unitId={storeId} /></div>
    <BulkImportRecent context={context} kind="customers" />
  </div>;
}
