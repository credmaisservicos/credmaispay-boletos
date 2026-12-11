import { PageHeader } from "@/components/chronicle/page-header";
import { storeCan } from "@/lib/store/permissions";
import { redirect } from "next/navigation";
import { ProductForm } from "@/app/loja/produtos/product-form";
import { StoreCrumb } from "@/components/store/store-crumb";
import { ErrorNote } from "@/components/ui";
import { requireStoreCan } from "@/lib/store/context";
import { isNicheKey } from "@/lib/store/catalog-fields";
import { productFormNiches } from "@/lib/store/niches";

/** New product or service (store admin). The niche starts as the store segment when it is one of the niches. */
export default async function NewProductPage() {
  const { client, membership, storeId } = await requireStoreCan("produtos_editar");
  if (!storeCan(membership, "produtos_editar")) redirect("/loja/produtos?permissao=1");
  const [{ data: store, error: storeError }, { data: maxInstallments, error: limitError }] = await Promise.all([
    client.from("stores").select("segment").eq("id", storeId).maybeSingle(),
    client.rpc("my_max_installments"),
  ]);
  const limit = Number(maxInstallments);
  const ready = !storeError && store && !limitError && Number.isInteger(limit) && limit >= 1 && limit <= 48;
  return <div className="chronicle-page product-module">
    <PageHeader title="Novo produto ou serviço" lead={<StoreCrumb parent="Produtos" href="/loja/produtos">Cadastro</StoreCrumb>} />
    {ready ? <ProductForm maxInstallments={limit} storeId={storeId} storeSegment={store.segment} defaultNiche={isNicheKey(store.segment) ? store.segment : null} niches={productFormNiches(store.segment)} />
      : <ErrorNote retry>Não foi possível confirmar o segmento da loja ou o limite de parcelas. Atualize antes de cadastrar um item.</ErrorNote>}
  </div>;
}
