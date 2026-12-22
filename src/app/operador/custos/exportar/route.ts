import { handleModuleExport } from "@/lib/module-export-handler";

/** Compatibility endpoint for the old costs-screen export link. */
export async function GET(request: Request) {
  const source = new URL(request.url);
  source.pathname = "/operador/exportar-modulos";
  source.searchParams.set("modulo", "custos");
  return handleModuleExport("operador", new Request(source, { method: request.method, headers: request.headers }));
}
