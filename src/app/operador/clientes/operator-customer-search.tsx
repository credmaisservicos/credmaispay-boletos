import { Search } from "lucide-react";
import { submitSearch } from "@/app/actions/search";

export function OperatorCustomerSearch({
  query,
  filter,
  store,
  stores,
  placeholder,
}: {
  query: string;
  filter: string;
  store: string;
  stores: { id: string; name: string }[];
  placeholder: string;
}) {
  return (
    <form action={submitSearch} className="a2-customer-search" role="search" aria-label="Filtrar nesta lista">
      <input type="hidden" name="to" value="/operador/clientes" />
      {filter && <input type="hidden" name="filtro" value={filter} />}
      <label>
        <Search size={16} aria-hidden="true" />
        <span className="screen-reader-only">Nome, CPF ou telefone</span>
        <input type="search" name="q" defaultValue={query} maxLength={100} placeholder={placeholder} autoComplete="off" />
      </label>
      <label className="a2-customer-store">
        <span className="screen-reader-only">Loja</span>
        <select name="loja" defaultValue={store} aria-label="Loja">
          <option value="">Todas as lojas</option>
          {stores.map((row) => (
            <option key={row.id} value={row.id}>
              {row.name}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="a2-button is-primary">
        Buscar
      </button>
    </form>
  );
}
