import { BulkImportRecent } from "@/components/store/bulk-import-recent";
import { StoreCrumb } from "@/components/store/store-crumb";
import { PageHeader } from "@/components/ui/page-header";
import { requireStoreCan } from "@/lib/store/context";
import { CustomerImport } from "./customer-import";
import "./importar.css";

/** Imports the store's existing customers from a spreadsheet. */
export default async function ImportCustomersPage() {
  const context = await requireStoreCan("clientes_importar");
  const { storeId, storeName } = context;
  return <div className="page-content ob-page lv-page">
    <PageHeader className="om-rise" title="Importar clientes" description={storeName}
      lead={<StoreCrumb parent="Clientes" href="/loja/clientes">Importação</StoreCrumb>} />
    <div className="om-rise"><CustomerImport key={storeId} unitId={storeId} /></div>
    <BulkImportRecent context={context} kind="customers" />
  </div>;
}
