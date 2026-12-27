import { lookupStoreApiResource } from "@/lib/store/api-read";
import { proxyStoreApiLookup } from "@/lib/store/api-go-proxy";

export async function GET(request: Request, { params }: { params: Promise<{ protocolo: string }> }) {
  const { protocolo } = await params;
  return proxyStoreApiLookup(request, () => lookupStoreApiResource(request, "solicitacoes", protocolo));
}
