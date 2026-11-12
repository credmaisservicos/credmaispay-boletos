import Link from "next/link";
import { Trash2 } from "lucide-react";
import { deleteStoreFilter, saveStoreFilter } from "@/app/actions/store-saved-filters";
import { MAX_STORE_SAVED_FILTERS, normalizeStoreSavedFilter, type StoreFilterScope } from "@/lib/store/saved-filters";
import "./saved-filters.css";

/**
 * Saved filters of a store list: one chip per saved view, a remove button and "Salvar filtro" for the
 * current filters (shown only when some filter is applied). Rows are private to the member (RLS).
 */
export function StoreSavedFilters({ scope, current, views, failed }: { scope: StoreFilterScope; current: string; views: { id: string; name: string; query: string }[]; failed: boolean }) {
  const currentQuery = normalizeStoreSavedFilter(scope, current);
  const base = `/loja/${scope}`;
  if (failed) return <p className="form-error" role="alert">Não foi possível carregar os filtros salvos.</p>;
  if (!views.length && !currentQuery) return null;
  return <div className="sf-views" aria-label="Filtros salvos">
    {views.map((view) => {
      const query = normalizeStoreSavedFilter(scope, view.query);
      return <span key={view.id} className="sf-view">
        {query === null ? <span className="ob-chip">{view.name} (inválido)</span> : <Link className="ob-chip" href={query ? `${base}?${query}` : base} aria-current={query === currentQuery ? "true" : undefined}>{view.name}</Link>}
        <form action={deleteStoreFilter}><input type="hidden" name="scope" value={scope} /><input type="hidden" name="id" value={view.id} /><input type="hidden" name="query" value={currentQuery ?? ""} />
          <button className="sf-view-x" type="submit" aria-label={`Remover filtro salvo ${view.name}`} title="Remover"><Trash2 size={14} aria-hidden /></button></form>
      </span>;
    })}
    {currentQuery && views.length < MAX_STORE_SAVED_FILTERS && !views.some((view) => normalizeStoreSavedFilter(scope, view.query) === currentQuery) && <details className="sf-new"><summary className="ob-chip">+ Salvar filtro</summary>
      <form action={saveStoreFilter} className="sf-form"><input type="hidden" name="scope" value={scope} /><input type="hidden" name="query" value={currentQuery} />
        <label className="screen-reader-only" htmlFor={`sf-name-${scope}`}>Nome do filtro</label>
        <input id={`sf-name-${scope}`} name="name" required maxLength={40} placeholder="Ex.: atrasados do Centro" />
        <button className="ob-btn is-dark" type="submit">Salvar filtro atual</button></form></details>}
  </div>;
}
