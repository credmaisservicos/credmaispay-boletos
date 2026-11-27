import { listStoreApiResources } from "@/lib/store/api-read";

export function GET(request: Request) {
  return listStoreApiResources(request, "antecipacoes");
}
