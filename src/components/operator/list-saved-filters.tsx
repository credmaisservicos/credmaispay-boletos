import Link from "next/link";
import { Trash2 } from "lucide-react";
import { deleteOperatorListFilter, saveOperatorListFilter } from "@/app/actions/operator-saved-filters";
import { PendingSubmit } from "@/components/pending-submit";
import { normalizeOperatorListFilter, operatorListFilterHref, operatorListFilterTitle, type OperatorListFilterScope } from "@/lib/operator/saved-list-filters";
import "./operator-saved-filters.css";

export function OperatorListSavedFilters({ scope, current, saved, storeNames, searching, feedback }: {
  scope: OperatorListFilterScope;
  current: string;
  saved: { data: { id: string; query: string }[] | null; error: unknown };
  storeNames?: ReadonlyMap<string, string>;
  searching?: boolean;
  feedback?: string;
}) {
  const currentQuery = normalizeOperatorListFilter(scope, current) ?? "";
  const presets = (saved.data ?? []).map(({ id, query }) => ({ id, query: normalizeOperatorListFilter(scope, query) }));
  const canSave = Boolean(currentQuery) && presets.length < 10 && !presets.some(({ query }) => query === currentQuery);
  if (saved.error) return <p className="form-error" role="alert">Não foi possível carregar os filtros salvos.</p>;
  if (!presets.length && !canSave && !feedback) return null;
  return <section aria-label="Filtros salvos">
    {feedback === "erro" && <p className="form-error" role="alert">Não foi possível salvar ou remover o filtro. O limite é de 10 filtros por operador.</p>}
    {(feedback === "salvo" || feedback === "removido") && <p className="a2-saved-filters-note" role="status">{feedback === "salvo" ? "Filtro salvo." : "Filtro removido."}</p>}
    <div className="a2-saved-filters">
      {presets.map(({ id, query }) => {
        const title = query ? operatorListFilterTitle(scope, query, storeNames) : "Filtro indisponível";
        return <span key={id} className="a2-saved-filter">
          {query ? <Link className="a2-button is-secondary" href={operatorListFilterHref(scope, query)} aria-current={query === currentQuery ? "true" : undefined}>{title}</Link>
            : <span className="a2-button is-secondary">{title}</span>}
          <form action={deleteOperatorListFilter}>
            <input type="hidden" name="scope" value={scope} />
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="query" value={currentQuery} />
            <PendingSubmit className="a2-saved-filter-remove" aria-label={"Remover filtro salvo " + title} title="Remover" pendingLabel="…"><Trash2 size={14} aria-hidden /></PendingSubmit>
          </form>
        </span>;
      })}
      {canSave && <form action={saveOperatorListFilter}>
        <input type="hidden" name="scope" value={scope} />
        <input type="hidden" name="query" value={currentQuery} />
        <PendingSubmit className="a2-button is-secondary">Salvar filtro atual</PendingSubmit>
      </form>}
    </div>
    {searching && canSave && <p className="a2-saved-filters-note">O texto da busca fica fora do filtro salvo.</p>}
  </section>;
}
