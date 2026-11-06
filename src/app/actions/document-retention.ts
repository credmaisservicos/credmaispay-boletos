"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { FinancialState } from "@/app/actions/financial-management";
import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { isPreviewMode } from "@/lib/preview/client";

const field = (data: FormData, key: string) => { const value = data.get(key); return typeof value === "string" ? value.trim() : ""; };

export async function manageDocumentRetention(_previous: FinancialState, data: FormData): Promise<FinancialState> {
  if (await isPreviewMode()) return { error: "A prévia não grava política nem autoriza remoções." };
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role ?? "admin", "admin")) return { error: "Só um administrador pode configurar ou aprovar retenção." };
  const version = Number(field(data, "version"));
  const reason = field(data, "reason");
  if (!Number.isSafeInteger(version) || version < 1 || reason.length < 3 || reason.length > 300 || field(data, "confirm") !== "yes") return { error: "Informe o motivo e marque a confirmação." };
  if (field(data, "mode") === "configure") {
    const values = ["attachment_days", "document_days", "approval_days", "rejected_days"].map((key) => field(data, key) === "" ? null : Number(field(data, key)));
    if (values.some((value) => value !== null && (!Number.isSafeInteger(value) || value < 1 || value > 36500))) return { error: "Cada prazo deve estar vazio ou ser um número inteiro entre 1 e 36500 dias." };
    const { error } = await context.client.rpc("configure_document_retention", { p_attachment_days: values[0], p_document_days: values[1], p_approval_days: values[2], p_rejected_days: values[3], p_version: version, p_reason: reason });
    if (error) return { error: "A política não foi salva. Ela pode ter sido alterada; atualize e confira os prazos." };
    revalidatePath("/operador/configuracoes/documentos");
    return { success: "Política salva. Nenhuma remoção foi autorizada; revise a prévia e aprove um lote separadamente." };
  }
  if (field(data, "mode") !== "approve") return { error: "Ação inválida." };
  const keys = data.getAll("keys");
  const parsed = z.array(z.string().regex(/^(attachment|document):[0-9a-f-]{36}$/i)).min(1).max(25).safeParse(keys);
  if (!parsed.success || new Set(parsed.data).size !== parsed.data.length) return { error: "Selecione entre 1 e 25 arquivos diferentes da prévia." };
  const { data: count, error } = await context.client.rpc("approve_document_retention_batch", { p_keys: parsed.data, p_version: version, p_reason: reason });
  if (error) return { error: "O lote não foi autorizado. A seleção, a política ou um caso mudou; atualize e confira a prévia." };
  revalidatePath("/operador/configuracoes/documentos");
  return { success: `${Number(count)} arquivo(s) autorizado(s) para remoção. A rotina só conclui após comprovar a ausência no Storage; acompanhe a fila abaixo.` };
}
