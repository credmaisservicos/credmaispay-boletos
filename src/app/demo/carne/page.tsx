import { DemoCarnetView } from "@/components/demo/demo-carnet-view";

export default async function DemoCarnetPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  return <DemoCarnetView requestId={id ?? ""} />;
}
