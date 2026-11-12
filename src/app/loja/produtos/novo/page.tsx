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
  return <div className="page-content ob-page">
    <header className="ob-hello om-rise"><div><p>Produtos e planos · Cadastro</p><h1>Novo produto ou serviço</h1><p>Escolha o nicho e os campos mudam para o seu ramo. O resumo ao lado mostra a parcela na hora.</p></div>
      <div className="ob-acts"><Link className="ob-btn" href="/loja/produtos">Voltar</Link></div></header>
    <ProductForm maxInstallments={Number(maxInstallments ?? 12) || 12} storeId={storeId} defaultNiche={isNicheKey(store?.segment) ? store.segment : null} />
  </div>;
}
