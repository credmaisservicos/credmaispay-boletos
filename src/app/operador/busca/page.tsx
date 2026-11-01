import { SearchResults } from "@/components/search-results";
import { requireOperator } from "@/lib/operator/context";

export default async function OperatorSearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { client } = await requireOperator();
  const { q } = await searchParams;
  return <SearchResults client={client} area="operator" query={q ?? ""} />;
}
