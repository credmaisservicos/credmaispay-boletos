import { ModalAction } from "@/components/modal-action";
import { PendingSubmit } from "@/components/pending-submit";
import { PageHeader } from "@/components/chronicle/page-header";
import { notFound, redirect } from "next/navigation";
import { registerPhoneUnit } from "@/app/actions/catalog-management";
import { ErrorNote } from "@/components/ui";
import { StoreCrumb } from "@/components/store/store-crumb";
import { requireStoreCan } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { variantLabel } from "@/lib/store/niches";
import { TableScroll } from "@/components/ui/data-table";

const ERRORS: Record<string, string> = {
  dados: "Informe um IMEI principal com 15 dígitos e, se houver, um IMEI secundário com 15 dígitos.",
  duplicado: "Um destes IMEIs já está cadastrado no sistema.",
  invalido: "Confira os IMEIs, a variação e o controle do produto.",
  registro: "Não foi possível cadastrar o aparelho. Atualize e tente novamente.",
};

export default async function ProductImeisPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ erro?: string; salvo?: string }>;
}) {
  const { client, storeId, storeSegment, membership } = await requireStoreCan("produtos_editar");
  if (!storeCan(membership, "produtos_editar")) redirect("/loja/produtos?permissao=1");
  if (storeSegment !== "celulares") notFound();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [{ data: product, error: productError }, { data: variants, error: variantError }] = await Promise.all([
    client.from("store_products").select("id,name,imei_tracked,track_stock,kind").eq("id", id).eq("store_id", storeId).maybeSingle(),
    client.from("product_variants").select("id,attributes,active").eq("product_id", id).eq("store_id", storeId).eq("active", true).order("created_at"),
  ]);
  if (!product && !productError) notFound();
  if (productError || !product || variantError) return <div className="chronicle-page product-module"><ErrorNote retry>Não foi possível carregar o cadastro de IMEIs. Atualize antes de movimentar aparelhos.</ErrorNote></div>;
  if (!product.imei_tracked || product.kind !== "product" || !product.track_stock) notFound();
  const { data: units, error: unitError } = await client.from("store_phone_units")
    .select("id,variant_id,imei_primary,imei_secondary,reserved_application_id,sale_id,created_at")
    .eq("store_id", storeId).eq("product_id", id).order("created_at", { ascending: false }).limit(500);
  const variantNames = new Map((variants ?? []).map((variant) => [variant.id, variantLabel(variant.attributes ?? {})]));
  return <div className="chronicle-page product-module">
    <PageHeader title={`IMEIs · ${product.name}`} description="Confira os aparelhos da unidade e registre os que chegaram ao estoque."
      lead={<StoreCrumb parent={product.name} href={`/loja/produtos/${id}`}>IMEIs</StoreCrumb>}
      actions={<ModalAction key={`${units?.[0]?.id ?? ""}:${query.erro ?? ""}:${query.salvo ?? ""}`}
        label="Cadastrar aparelho" subtitle={product.name} triggerClassName="chronicle-button settings-primary-action"
        defaultOpen={Boolean(query.erro)}>
      {query.erro && <ErrorNote>{ERRORS[query.erro] ?? "Não foi possível cadastrar o aparelho."}</ErrorNote>}
      <form action={registerPhoneUnit} className="form-grid">
        <input type="hidden" name="product_id" value={id} />
        {variants?.length > 0 && <div className="form-field"><label htmlFor="phone-unit-variant">Variação</label><select id="phone-unit-variant" name="variant_id" required><option value="">Escolha a variação</option>{variants.map((variant) => <option key={variant.id} value={variant.id}>{variantNames.get(variant.id) ?? "Variação"}</option>)}</select></div>}
        {!variants?.length && <input type="hidden" name="variant_id" value="" />}
        <div className="form-field"><label htmlFor="imei-primary">IMEI 1</label><input id="imei-primary" name="imei_primary" inputMode="numeric" autoComplete="off" minLength={15} maxLength={15} pattern="[0-9]{15}" required /></div>
        <div className="form-field"><label htmlFor="imei-secondary">IMEI 2 (opcional)</label><input id="imei-secondary" name="imei_secondary" inputMode="numeric" autoComplete="off" minLength={15} maxLength={15} pattern="[0-9]{15}" /></div>
        <div className="form-field-wide"><PendingSubmit className="button-primary" pendingLabel="Cadastrando…">Cadastrar e adicionar ao estoque</PendingSubmit></div>
      </form>
      </ModalAction>} />
    {query.salvo && <p className="info-banner" role="status">Aparelho cadastrado e adicionado ao estoque.</p>}
    {unitError && <ErrorNote retry>Não foi possível carregar os aparelhos cadastrados.</ErrorNote>}
    <section className="chronicle-widget product-imei-list">
      <h2>Aparelhos cadastrados ({unitError ? "—" : units?.length ?? 0})</h2>
      {!unitError && (!units || units.length === 0) && <p className="ob-quiet">Nenhum aparelho cadastrado para este produto.</p>}
      {units && units.length > 0 && <TableScroll label={`Aparelhos de ${product.name}`}><table className="data-table"><thead><tr><th>IMEI 1</th><th>IMEI 2</th><th>Variação</th><th>Situação</th><th>Cadastro</th></tr></thead><tbody>
        {units.map((unit) => <tr key={unit.id}><td>{unit.imei_primary}</td><td>{unit.imei_secondary ?? "—"}</td><td>{unit.variant_id ? variantNames.get(unit.variant_id) ?? "Variação removida" : "—"}</td>
          <td>{unit.sale_id ? "Vendido no crediário" : unit.reserved_application_id ? "Reservado para análise/venda" : "Disponível"}</td><td>{new Date(unit.created_at).toLocaleDateString("pt-BR")}</td></tr>)}
      </tbody></table></TableScroll>}
      {units && units.length === 500 && <p className="ob-quiet">Exibindo os 500 cadastros mais recentes.</p>}
    </section>
  </div>;
}
