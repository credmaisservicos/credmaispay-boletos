import Link from "next/link";
import type { ReactNode } from "react";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { SearchForm } from "@/components/search-form";
import { AutoSubmitSelect } from "./auto-submit-select";

export type ListTab = { label: string; href: string; count?: number; current: boolean };
export type ActiveFilter = { label: string; removeHref: string };
type Option = { value: string; label: string };

/**
 * One filter bar for every list: area tabs (only the ones with items), search, sort and a "Filtros" panel with the
 * less used fields, plus the active filters as removable chips. Plain GET form: works without JavaScript; the sort
 * select submits on change when JavaScript is available. `sealedSearch` posts through SearchForm so a typed CPF/CNPJ
 * reaches the page as a sealed reference, never as digits in the URL.
 */
export function ListToolbar({ action, label, sealedSearch = false, hidden = {}, search, sort, filters, filterCount = 0, active = [], clearHref, tabs, tabsLabel = "Filtrar por área", showEmptyTabs = false, extra }: {
  action: string;
  label: string;
  sealedSearch?: boolean;
  hidden?: Record<string, string | null | undefined>;
  search?: { name: string; value: string; placeholder: string; maxLength?: number; id?: string };
  sort?: { name: string; value: string; options: Option[] };
  filters?: ReactNode;
  filterCount?: number;
  active?: ActiveFilter[];
  clearHref?: string;
  tabs?: ListTab[];
  tabsLabel?: string;
  showEmptyTabs?: boolean;
  /** Extra controls on the search row (e.g. a barcode reader filling the search). */
  extra?: ReactNode;
}) {
  const visibleTabs = tabs?.filter((tab) => showEmptyTabs || tab.current || tab.count === undefined || tab.count > 0) ?? [];
  return <div className="list-toolbar">
    {visibleTabs.length > 1 && <nav className="lt-tabs" aria-label={tabsLabel}>{visibleTabs.map((tab) =>
      <Link key={tab.href} href={tab.href} className={`lt-tab${tab.current ? " is-on" : ""}`} aria-current={tab.current ? "page" : undefined}>
        {tab.label}{tab.count !== undefined && <span className="lt-count">{tab.count}</span>}
      </Link>)}</nav>}
    <FormShell action={action} sealed={sealedSearch} label={label}>
      {Object.entries(hidden).map(([name, value]) => value ? <input key={name} type="hidden" name={name} value={value} /> : null)}
      {search && <label className="lt-search">
        <Search size={16} aria-hidden />
        <span className="screen-reader-only">Buscar</span>
        <input id={search.id} type="search" name={search.name} defaultValue={search.value} maxLength={search.maxLength ?? 160} autoComplete="off" placeholder={search.placeholder} />
      </label>}
      {sort && <label className="lt-sort"><span className="screen-reader-only">Ordenar por</span>
        <AutoSubmitSelect name={sort.name} defaultValue={sort.value}>{sort.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</AutoSubmitSelect>
      </label>}
      {filters && <details className="lt-more" open={false}>
        <summary><SlidersHorizontal size={16} aria-hidden /> Filtros{filterCount > 0 && <span className="lt-count">{filterCount}</span>}</summary>
        <div className="lt-panel">{filters}<div className="lt-panel-actions"><button type="submit" className="button-primary">Aplicar filtros</button></div></div>
      </details>}
      {(search || sort) && <button type="submit" className="lt-submit">Buscar</button>}
      {extra}
    </FormShell>
    {(active.length > 0 || clearHref) && <div className="lt-active" aria-label="Filtros ativos">
      {active.map((filter) => <Link key={filter.removeHref + filter.label} href={filter.removeHref} className="lt-chip" aria-label={`Remover filtro ${filter.label}`}>
        {filter.label} <X size={14} aria-hidden />
      </Link>)}
      {clearHref && <Link href={clearHref} className="lt-clear">Limpar tudo</Link>}
    </div>}
  </div>;
}

function FormShell({ action, sealed, label, children }: { action: string; sealed: boolean; label: string; children: ReactNode }) {
  return sealed
    ? <SearchForm to={action} className="lt-form" role="search" aria-label={label}>{children}</SearchForm>
    : <form action={action} className="lt-form" role="search" aria-label={label}>{children}</form>;
}
