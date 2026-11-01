import { getAccessContext } from "@/lib/auth/access";

/** JSON export of every record of a CPF (operator session; the database audits the export). */
export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") return new Response("Acesso negado.", { status: 403 });
  const cpf = (new URL(request.url).searchParams.get("cpf") ?? "").replace(/\D/g, "");
  if (cpf.length !== 11) return new Response("CPF inválido.", { status: 400 });
  const { data, error } = await context.client.rpc("customer_data_export", { p_cpf: cpf });
  if (error) return new Response("Não foi possível exportar.", { status: 500 });
  return new Response(JSON.stringify(data, null, 2), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="dados-cpf-${cpf.slice(-4)}.json"`, "Cache-Control": "no-store" },
  });
}
