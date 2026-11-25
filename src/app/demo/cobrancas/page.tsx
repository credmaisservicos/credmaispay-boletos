import { DemoBillingWorkspace } from "@/components/demo/demo-billing-workspace";

export default async function DemoBillingPage({ searchParams }: { searchParams: Promise<{ id?: string; view?: string }> }) {
  const query = await searchParams;
  return <DemoBillingWorkspace key={`${query.id ?? ""}:${query.view ?? ""}`} requestId={query.id ?? ""} initialView={query.view === "store" ? "loja" : "operador"} />;
}
