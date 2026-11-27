import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";

const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };

export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" ||
    !operatorCan(context.membership.operator_role, "admin")) {
    return new Response("Acesso negado.", { status: 403, headers });
  }

  const contract = new URL(request.url).searchParams.get("contrato");
  if (contract !== "credmaispay-loja" && contract !== "loja-cliente") {
    return new Response("Minuta não encontrada.", { status: 404, headers });
  }

  const filename = `${contract}.pdf`;
  const pdf = await readFile(join(process.cwd(), "docs", "contratos", "minutas", filename));
  return new Response(new Uint8Array(pdf), {
    headers: { ...headers, "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="minuta-${filename}"` },
  });
}
