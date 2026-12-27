import { listStoreApiResources } from "@/lib/store/api-read";
import { writeStoreApiRows } from "@/lib/store/api-write";
import { proxyStoreApiImport, proxyStoreApiList } from "@/lib/store/api-go-proxy";

export function GET(request: Request) {
  return proxyStoreApiList(request, "clientes", () => listStoreApiResources(request, "clientes"));
}

export function POST(request: Request) {
  return proxyStoreApiImport(request, "clientes", () => writeStoreApiRows(request, "clientes"));
}
