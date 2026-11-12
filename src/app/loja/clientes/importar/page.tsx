import Link from "next/link";
import { requireStoreCan } from "@/lib/store/context";
import { CustomerImport } from "./customer-import";
import "./importar.css";

/** Imports the store's existing customers from a spreadsheet. */
export default async function ImportCustomersPage() {
  await requireStoreCan(["vender", "clientes"]);
  return <div className="page-content ob-page lv-page">
    <header className="ob-hello om-rise"><div><p>Clientes · Importação</p><h1>Importar clientes</h1><p>Traga a carteira que você já tem numa planilha: confira a prévia antes de salvar.</p></div><div className="ob-acts"><Link className="ob-btn" href="/loja/clientes">Voltar aos clientes</Link></div></header>
    <div className="om-rise"><CustomerImport /></div>
  </div>;
}
