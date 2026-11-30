import { listStoreApiResources } from "@/lib/store/api-read";
import { writeStoreApiRows } from "@/lib/store/api-write";

export function GET(request: Request) {
  return listStoreApiResources(request, "clientes");
}

export function POST(request: Request) {
  return writeStoreApiRows(request, "clientes");
}
