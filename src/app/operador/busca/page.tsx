import { OperatorSearchResults } from "./search-results";
import { requireOperator } from "@/lib/operator/context";
import { searchTerm } from "@/lib/security/document-ref.mjs";

export default async function OperatorSearchPage({ searchParams }: { searchParams: Promise<{ q?: string; tipo?: string; ref?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const { term, ref } = searchTerm(params);
  return <OperatorSearchResults client={client} query={term} sealedRef={ref} type={params.tipo} />;
}
