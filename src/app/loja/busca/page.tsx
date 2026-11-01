import { SearchResults } from "@/components/search-results";
import { requireStore } from "@/lib/store/context";

export default async function StoreSearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { client } = await requireStore();
  const { q } = await searchParams;
  return <SearchResults client={client} area="store" query={q ?? ""} />;
}
