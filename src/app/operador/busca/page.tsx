import { OperatorSearchResults } from "./search-results";
import { requireOperator } from "@/lib/operator/context";

export default async function OperatorSearchPage({ searchParams }: { searchParams: Promise<{ q?: string; tipo?: string }> }) {
  const { client } = await requireOperator();
  const { q, tipo } = await searchParams;
  return <OperatorSearchResults client={client} query={q ?? ""} type={tipo} />;
}
