import { listStoreApiResources } from "@/lib/store/api-read";
import { proxyStoreApiList } from "@/lib/store/api-go-proxy";

export function GET(request: Request) {
  return proxyStoreApiList(request, "antecipacoes", () => listStoreApiResources(request, "antecipacoes"));
}
