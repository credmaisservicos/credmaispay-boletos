import type { Metadata } from "next";
import { NetworkList } from "../network-overview";

export const metadata: Metadata = { title: "Financeiro da rede · CredMaisPay" };

export default function NetworkFinancePage({ searchParams }: PageProps<"/unidades/financeiro">) {
  return <NetworkList section="financeiro" searchParams={searchParams} />;
}
