import Link from "next/link";
import { redirect } from "next/navigation";
import { ProductForm } from "@/app/loja/produtos/product-form";
import { requireStore } from "@/lib/store/context";
import { isNicheKey } from "@/lib/store/niches";

/** New product or service (store admin). The niche starts as the store segment when it is one of the niches. */
export default async function NewProductPage() {
  const { client, membership, storeId } = await requireStore();
  if (membership.role !== "store_admin") redirect("/loja/produtos?permissao=1");
  const [{ data: store }, { data: maxInstallments }] = await Promise.all([
    client.from("stores").select("segment").eq("id", storeId).maybeSingle(),
    client.rpc("my_max_installments"),
  ]);
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Produtos e planos</p><h1>Novo produto ou serviço</h1><p>Escolha o nicho: os campos mudam para o que importa no seu ramo. Quase tudo é escolhido na lista.</p></div>
      <Link className="button-secondary" href="/loja/produtos">Voltar</Link></div>
    <ProductForm maxInstallments={Number(maxInstallments ?? 12) || 12} storeId={storeId} defaultNiche={isNicheKey(store?.segment) ? store.segment : null} />
  </div>;
}
