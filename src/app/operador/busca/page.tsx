import { OperatorSearchResults } from "./search-results";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { searchTerm } from "@/lib/security/document-ref.mjs";

export default async function OperatorSearchPage({ searchParams }: { searchParams: Promise<{ q?: string; tipo?: string; ref?: string }> }) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const { term, ref } = searchTerm(params);
  return <OperatorSearchResults client={client} canReadCpf={operatorCan(membership.operator_role, "credit")} query={term} sealedRef={ref} type={params.tipo} />;
}
