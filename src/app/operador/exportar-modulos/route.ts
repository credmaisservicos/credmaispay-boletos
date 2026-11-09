import { handleModuleExport } from "@/lib/module-export-handler";
export async function GET(request: Request) { return handleModuleExport("operador", request); }
