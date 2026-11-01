import { CpfLookup } from "@/components/store/cpf-lookup";
import { requireStore } from "@/lib/store/context";

export default async function StoreCpfLookupPage() {
  await requireStore();
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Área da loja</p><h1>Consultar CPF</h1><p>Antes de preencher a ficha, veja se o cliente já compra no crediário, se tem algo em aberto ou em atraso.</p></div></div>
    <CpfLookup />
  </div>;
}
