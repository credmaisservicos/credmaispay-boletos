import { redirect } from "next/navigation";
import { BUREAU_DESCRIPTIONS, BUREAU_GROUPS, bureauGroup, documentLabel } from "@/lib/bureau/items";
import { loadBureauCatalog } from "@/lib/bureau/run";
import { requireStore } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { formatCents, formatDateTime } from "@/lib/ui/labels";

/** Every item of the provider catalog with the store price (provider price + CredMaisPay markup). */
export default async function StoreBureauPricesPage() {
  const { client, membership } = await requireStore();
  if (!storeCan(membership, "vender") && !storeCan(membership, "financeiro")) redirect("/loja?permissao=1");
  const catalog = await loadBureauCatalog(client);
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Consultas de crédito</p><h1>Preços</h1><p>Valor cobrado do saldo da loja por item consultado{catalog.updatedAt ? `. Preços atualizados em ${formatDateTime(catalog.updatedAt)}` : ""}.</p></div></div>
    {BUREAU_GROUPS.map((group) => {
      const items = catalog.items.filter((item) => bureauGroup(item.code) === group);
      if (!items.length) return null;
      return <section key={group} className="panel mb-3"><div className="panel-header"><div><h2>{group}</h2></div></div>
        <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[560px]">
          <thead><tr><th>Item</th><th>Documento</th><th>Preço</th></tr></thead>
          <tbody>{items.map((item) => <tr key={item.code}>
            <td><strong>{item.name}</strong><small className="block text-muted">{BUREAU_DESCRIPTIONS[item.code] ?? ""}{item.requires_cep ? " Precisa do CEP." : ""}</small></td>
            <td>{documentLabel(item.documents)}</td>
            <td className="font-bold">{formatCents(item.store_cents)}</td>
          </tr>)}</tbody>
        </table></div>
      </section>;
    })}
    <p className="text-[11px] text-muted">O total da consulta é a soma dos itens escolhidos. Item que o birô não retornar é estornado no saldo; se a consulta inteira falhar, tudo é estornado.</p>
  </div>;
}
