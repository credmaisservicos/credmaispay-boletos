import { Search } from "lucide-react";
import { submitSearch } from "@/app/actions/search";

export function OperatorCustomerSearch({ query, filter, placeholder }: { query: string; filter: string; placeholder: string }) {
  return <form action={submitSearch} className="a2-customer-search" role="search" aria-label="Buscar clientes">
    <input type="hidden" name="to" value="/operador/clientes" />
    {filter && <input type="hidden" name="filtro" value={filter} />}
    <label><Search size={16} aria-hidden="true" /><span className="screen-reader-only">Nome, CPF ou telefone</span><input type="search" name="q" defaultValue={query} maxLength={100} placeholder={placeholder} autoComplete="off" /></label>
    <button type="submit" className="a2-button is-primary">Buscar</button>
  </form>;
}
