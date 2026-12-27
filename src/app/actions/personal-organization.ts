"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { customerRpc, customerToken } from "@/lib/customer/session";
import { parseReportDefinition } from "@/lib/operator/report-presets";
import { storeListPage } from "@/lib/store/list-filters";
import { requestUnitSelection } from "@/lib/store/active-unit";
import { notificationTypeFilter } from "@/lib/ui/notifications";

const field = (data: FormData, key: string) => String(data.get(key) ?? "").trim();

export async function manageNotifications(data: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || !["operator", "store_admin", "store_staff"].includes(context.membership.role)) redirect("/acesso-negado");
  const area = context.membership.role === "operator" ? "/operador" : "/loja";
  const filter = ["nao-lidas", "arquivadas"].includes(field(data, "filtro")) ? field(data, "filtro") : "";
  const path = `${area}/notificacoes`;
  const search = new URLSearchParams(filter ? { filtro: filter } : {});
  const type = notificationTypeFilter(field(data, "tipo"));
  if (type) search.set("tipo", type.key);
  const page = storeListPage(field(data, "pagina"));
  if (page > 1) search.set("pagina", String(page));
  const ids = z.array(z.uuid()).min(1).max(200).safeParse([...new Set(data.getAll("ids").map(String))]);
  const action = z.enum(["read", "unread", "archive", "restore"]).safeParse(field(data, "operation"));
  let failed = !ids.success || !action.success;
  if (ids.success && action.success) {
    const manageWithNext = async () => {
      const { error } = await context.client.rpc("manage_own_notifications", { p_ids: ids.data, p_action: action.data });
      return Boolean(error);
    };
    const backendURL = process.env.GO_BACKEND_INTERNAL_URL?.trim();
    let token: string | undefined;
    try {
      token = (await context.client.auth?.getSession?.())?.data?.session?.access_token;
    } catch {
      token = undefined;
    }
    if (!backendURL || !token) {
      failed = await manageWithNext();
    } else {
      try {
        const base = new URL(backendURL);
        if (!["http:", "https:"].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
          failed = await manageWithNext();
        } else {
          const { requested, explicit } = await requestUnitSelection();
          const headers: Record<string, string> = { authorization: `Bearer ${token}`, "content-type": "application/json" };
          if (requested && (explicit || context.unit.multi)) headers["x-active-store"] = requested;
          const response = await fetch(new URL("/api/actions/notifications/manage-selection", base), {
            method: "POST", headers, body: JSON.stringify({ ids: ids.data, operation: action.data }),
            cache: "no-store", signal: AbortSignal.timeout(5_000),
          });
          failed = response.status >= 500 ? await manageWithNext() : !response.ok;
        }
      } catch {
        failed = await manageWithNext();
      }
    }
  }
  search.set(failed ? "erro" : "atualizadas", "1");
  revalidatePath(path);
  redirect(`${path}?${search}`);
}

export async function manageCustomerActivity(data: FormData) {
  const token = await customerToken();
  if (!token) redirect("/cliente");
  const action = z.enum(["read", "unread", "archive", "restore"]).safeParse(field(data, "operation"));
  const key = field(data, "event_key");
  const at = field(data, "event_at");
  const result = action.success && key.length <= 100 && Number.isFinite(Date.parse(at)) ? await customerRpc<string>("customer_manage_activity", { p_token: token, p_key: key, p_action: action.data, p_event_at: at }) : "invalid";
  if (result === "invalid_session") redirect("/cliente");
  revalidatePath("/cliente/avisos");
  const filter = ["arquivadas", "nao-lidas"].includes(field(data, "filtro")) ? `filtro=${field(data, "filtro")}&` : "";
  redirect(`/cliente/avisos?${filter}${result === "ok" ? "atualizado=1" : "erro=1"}`);
}

export async function saveReportPreset(data: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  const title = z.string().min(2).max(80).safeParse(field(data, "preset_title"));
  const definition = parseReportDefinition({ ...Object.fromEntries(data), c: data.getAll("c").map(String) });
  const recovery = new URLSearchParams({ erro: "modelo", preset_title: field(data, "preset_title").slice(0, 80) });
  if (definition) {
    for (const key of ["base", "de", "ate", "loja", "status"] as const) if (definition[key]) recovery.set(key, definition[key]);
    for (const column of definition.c) recovery.append("c", column);
  }
  if (!title.success || !definition) redirect(`/operador/relatorios/montar?${recovery}`);
  const { data: id, error } = await context.client.rpc("manage_report_preset", { p_action: "save", p_title: title.data, p_definition: definition });
  if (error || !id) redirect(`/operador/relatorios/montar?${recovery}`);
  revalidatePath("/operador/relatorios/montar");
  redirect(`/operador/relatorios/montar?modelo=${id}&salvo=1`);
}

export async function manageReportPreset(data: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  const id = z.uuid().safeParse(field(data, "id"));
  const action = z.enum(["rename", "duplicate", "delete"]).safeParse(field(data, "operation"));
  const title = field(data, "title");
  if (!id.success || !action.success || (action.data !== "delete" && (title.length < 2 || title.length > 80))) redirect("/operador/relatorios/montar?erro=modelo");
  const { data: result, error } = await context.client.rpc("manage_report_preset", { p_action: action.data, p_id: id.data, p_title: title || null });
  if (error) redirect("/operador/relatorios/montar?erro=modelo");
  revalidatePath("/operador/relatorios/montar");
  redirect(action.data === "delete" ? "/operador/relatorios/montar?excluido=1" : `/operador/relatorios/montar?modelo=${result}&salvo=1`);
}
