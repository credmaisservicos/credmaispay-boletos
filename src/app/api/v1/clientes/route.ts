import { writeStoreApiRows } from "@/lib/store/api-write";

export function POST(request: Request) {
  return writeStoreApiRows(request, "clientes");
}
