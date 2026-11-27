import { lookupStoreApiResource } from "@/lib/store/api-read";

export async function GET(request: Request, { params }: { params: Promise<{ cpf: string }> }) {
  return lookupStoreApiResource(request, "clientes", (await params).cpf);
}
