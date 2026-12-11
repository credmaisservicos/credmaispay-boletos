import { PageHeader } from "@/components/chronicle/page-header";
import "../bureau.css";
import { queryText } from "@/lib/ui/search-params.mjs";
import Link from "next/link";
import { ListToolbar } from "@/components/ui/list-toolbar";
import { redirect } from "next/navigation";
import { BUREAU_DESCRIPTIONS, BUREAU_GROUPS, bureauGroup, documentLabel } from "@/lib/bureau/items";
import { loadBureauCatalog } from "@/lib/bureau/run";
import { ErrorNote } from "@/components/ui";
import { StoreCrumb } from "@/components/store/store-crumb";
import { requireStore } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import styles from "../consultas.module.css";

const searchable = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR");

/** Cached provider catalog, filtered locally on the server without spending the store balance. */
export default async function StoreBureauPricesPage({ searchParams }: { searchParams: Promise<{ q?: string; documento?: string; grupo?: string; ordem?: string }> }) {
  const { client, membership } = await requireStore();
  if (!storeCan(membership, "consultas_ler")) redirect("/loja?permissao=1");
  const [catalog, params] = await Promise.all([loadBureauCatalog(client), searchParams]);
  const term = queryText(params.q), document = ["cpf", "cnpj"].includes(params.documento ?? "") ? params.documento! : "";
  const group = BUREAU_GROUPS.find(value => value === params.grupo) ?? "";
  const order = params.ordem === "nome" ? "nome" : "preco";
  const items = catalog.items.filter(item => (!document || item.documents.includes(document)) && (!group || bureauGroup(item.code) === group) && (!term || searchable(`${item.name} ${item.code} ${BUREAU_DESCRIPTIONS[item.code] ?? ""}`).includes(searchable(term))))
    .sort((a, b) => (order === "preco" ? a.store_cents - b.store_cents : 0) || a.name.localeCompare(b.name, "pt-BR"));
  const filtered = Boolean(term || document || group || order !== "preco");
  const canConsult = storeCan(membership, "consultas_fazer");

  return <div className="chronicle-page chronicle-queue store-list-page bureau-module bureau-precos">
    <PageHeader title="Tabela de preços" description="Confira o valor por item. O total aparece antes da confirmação da consulta." lead={<StoreCrumb parent={canConsult ? "Consultas de crédito" : "Histórico e extrato"} href={canConsult ? "/loja/consultas" : "/loja/consultas/historico"}>Preços</StoreCrumb>} actions={canConsult && !catalog.loadError && catalog.storeEnabled && (catalog.configured || catalog.preview) && <Link className="chronicle-button" data-primary href="/loja/consultas#consultar">Escolher itens para consulta</Link>} />
    {catalog.loadError && <ErrorNote retry>Não foi possível consultar os itens ou as configurações de preço. Nenhum preço foi presumido.</ErrorNote>}
    {!catalog.loadError && !catalog.configured && !catalog.preview && <div className="info-banner">Novas consultas estão indisponíveis. A tabela mostra somente os preços cadastrados; confirme a disponibilidade com a CredMaisPay.</div>}
    {!catalog.loadError && !catalog.storeEnabled && <div className="info-banner">Novas consultas estão desativadas para as lojas. O histórico continua disponível.</div>}
    <section className={`chronicle-widget ${styles.filters}`}><div className="chronicle-widget-header"><div><h2>Encontrar itens de consulta</h2><p>A ordenação vale dentro de cada grupo.{catalog.updatedAt && ` Preços atualizados em ${formatDateTime(catalog.updatedAt)}.`}</p></div></div>
      <ListToolbar action="/loja/consultas/precos" label="Buscar item do catálogo"
        search={{ name: "q", value: term, maxLength: 100, placeholder: "Nome, código ou descrição", id: "bureau-price-search" }}
        sort={{ name: "ordem", value: order, options: [{ value: "preco", label: "Menor preço" }, { value: "nome", label: "Nome" }] }}
        filterCount={[document, group].filter(Boolean).length}
        filters={<>
          <label htmlFor="bureau-price-document">Documento<select id="bureau-price-document" name="documento" defaultValue={document}><option value="">CPF e CNPJ</option><option value="cpf">CPF</option><option value="cnpj">CNPJ</option></select></label>
          <label htmlFor="bureau-price-group">Grupo<select id="bureau-price-group" name="grupo" defaultValue={group}><option value="">Todos os grupos</option>{BUREAU_GROUPS.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
        </>}
        clearHref={filtered ? "/loja/consultas/precos" : undefined} />
      {!catalog.loadError && <p className="store-result-summary" role="status">{items.length} de {catalog.items.length} itens do catálogo.</p>}
    </section>
    {!catalog.loadError && items.length === 0 && <section className="queue-empty"><h2>{catalog.items.length ? "Nenhum item neste filtro" : "Catálogo vazio"}</h2><p>{catalog.items.length ? "Ajuste a busca ou limpe os filtros acima." : "Fale com a CredMaisPay para conferir a disponibilidade do catálogo."}</p>{!catalog.items.length && <Link className="button-secondary" href="/loja/suporte?novo=1#novo">Pedir ajuda</Link>}</section>}
    {BUREAU_GROUPS.map(name => {
      const groupItems = items.filter(item => bureauGroup(item.code) === name);
      if (!groupItems.length) return null;
      return <section key={name} className="chronicle-widget"><div className="chronicle-widget-header"><div><h2>{name}</h2><p>{groupItems.length} item(ns)</p></div></div><div className="queue-records overflow-x-auto"><table className="queue-table data-table store-cards"><thead><tr><th>Item</th><th>Documento</th><th>Preço por item</th></tr></thead><tbody className="om-stagger">{groupItems.map(item => <tr key={item.code}><td data-label="Item"><strong>{item.name}</strong><small>{BUREAU_DESCRIPTIONS[item.code] ?? ""}{item.requires_cep ? " Precisa do CEP." : ""}</small><small>Código: {item.code}</small></td><td data-label="Documento">{documentLabel(item.documents)}</td><td data-label="Preço por item"><strong>{formatCents(item.store_cents)}</strong></td></tr>)}</tbody></table></div></section>;
    })}
    <p className="page-footnote">O total estimado é a soma dos itens escolhidos. Itens não retornados pelo birô são estornados no saldo; se a consulta inteira falhar, o valor é estornado.</p>
  </div>;
}
