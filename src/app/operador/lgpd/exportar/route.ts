import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";

/** JSON export of every record of a CPF (operator session; the database audits the export). */
async function exportCpf(raw: FormDataEntryValue | null) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role, "admin")) {
    return new Response("Acesso negado.", { status: 403 });
  }
  const cpf = (typeof raw === "string" ? raw : "").replace(/\D/g, "");
  if (cpf.length !== 11) return new Response("CPF inválido.", { status: 400 });
  const { data, error } = await context.client.rpc("customer_data_export", { p_cpf: cpf });
  if (error) return new Response("Não foi possível exportar.", { status: 500 });
  return new Response(JSON.stringify(data, null, 2), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="dados-cpf-${cpf.slice(-4)}.json"`, "Cache-Control": "no-store" },
  });
}

/** The page form posts the CPF in the body, so it never lands in the URL (the old GET ?cpf= is gone). */
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  return exportCpf(form?.get("cpf") ?? null);
}
