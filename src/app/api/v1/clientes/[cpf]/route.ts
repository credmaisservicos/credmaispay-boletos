import { lookupStoreApiResource } from "@/lib/store/api-read";
import { proxyStoreApiLookup } from "@/lib/store/api-go-proxy";

export async function GET(request: Request, { params }: { params: Promise<{ cpf: string }> }) {
  const { cpf } = await params;
  return proxyStoreApiLookup(request, () => lookupStoreApiResource(request, "clientes", cpf));
}
