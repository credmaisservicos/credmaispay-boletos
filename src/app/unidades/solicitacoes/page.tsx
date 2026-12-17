import type { Metadata } from "next";
import { NetworkList } from "../network-overview";

export const metadata: Metadata = { title: "Solicitações e vendas da rede · CredCompras" };

export default function NetworkApplicationsPage({ searchParams }: PageProps<"/unidades/solicitacoes">) {
  return <NetworkList section="solicitacoes" searchParams={searchParams} />;
}
