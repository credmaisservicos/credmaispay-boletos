import { lookupStoreApiResource } from "@/lib/store/api-read";

export async function GET(request: Request, { params }: { params: Promise<{ protocolo: string }> }) {
  return lookupStoreApiResource(request, "solicitacoes", (await params).protocolo);
}
