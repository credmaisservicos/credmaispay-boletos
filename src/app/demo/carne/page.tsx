import { DemoCarnetView } from "@/components/demo/demo-carnet-view";

export default async function DemoCarnetPage({ searchParams }: { searchParams: Promise<{ id?: string; view?: string }> }) {
  const { id = "", view } = await searchParams;
  return <DemoCarnetView key={id} requestId={id} view={view === "operator" ? "operador" : "loja"} />;
}
