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

async function manageReportPresetWithGo(backendURL: string, token: string, input: { operation: string; id?: string; title?: string; definition?: unknown }) {
  let target: URL;
  try {
    const base = new URL(backendURL);
    if (!["http:", "https:"].includes(base.protocol) || base.username || base.password || base.search || base.hash) return { attempted: false, ok: false };
    target = new URL("/api/actions/operator/report-presets", base);
  } catch {
    return { attempted: false, ok: false };
  }
  try {
    const response = await fetch(target, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(input),
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (input.operation === "delete") return { attempted: true, ok: response.status === 204 };
    if (!response.ok) return { attempted: true, ok: false };
    const result: unknown = await response.json();
    const id = result && typeof result === "object" && "id" in result ? z.uuid().safeParse(result.id) : null;
    return id?.success ? { attempted: true, ok: true, id: id.data } : { attempted: true, ok: false };
  } catch {
    // The write may have committed before a transport failure; never replay it through Next.
    return { attempted: true, ok: false };
  }
}

async function manageCustomerActivityWithGo(backendURL: string, token: string, input: { event_key: string; operation: string; event_at: string }): Promise<string | null> {
  let target: URL;
  try {
    const base = new URL(backendURL);
    if (!["http:", "https:"].includes(base.protocol) || base.username || base.password || base.search || base.hash) return null;
    target = new URL("/api/actions/customer/manage-activity", base);
  } catch {
    return null;
  }
  try {
    const response = await fetch(target, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(input),
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (response.status === 401) return "invalid_session";
    if (response.status >= 500) return null;
    if (!response.ok) return "invalid";
    const result: unknown = await response.json();
    return result && typeof result === "object" && "result" in result && typeof result.result === "string" ? result.result : null;
  } catch {
    return null;
  }
}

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
  let result: string | null = "invalid";
  if (action.success && key.length <= 100 && Number.isFinite(Date.parse(at))) {
    const backendURL = process.env.GO_BACKEND_INTERNAL_URL?.trim();
    result = backendURL
      ? (await manageCustomerActivityWithGo(backendURL, token, { event_key: key, operation: action.data, event_at: at }))
        ?? await customerRpc<string>("customer_manage_activity", { p_token: token, p_key: key, p_action: action.data, p_event_at: at })
      : await customerRpc<string>("customer_manage_activity", { p_token: token, p_key: key, p_action: action.data, p_event_at: at });
  }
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
  let id: string | null = null;
  const backendURL = process.env.GO_BACKEND_INTERNAL_URL?.trim();
  let token: string | undefined;
  try {
    token = (await context.client.auth?.getSession?.())?.data?.session?.access_token;
  } catch {
    token = undefined;
  }
  const go = backendURL && token ? await manageReportPresetWithGo(backendURL, token, { operation: "save", title: title.data, definition }) : { attempted: false, ok: false };
  if (go.attempted) id = go.ok ? go.id ?? null : null;
  else {
    const result = await context.client.rpc("manage_report_preset", { p_action: "save", p_title: title.data, p_definition: definition });
    id = result.error || typeof result.data !== "string" ? null : result.data;
  }
  if (!id) redirect(`/operador/relatorios/montar?${recovery}`);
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
  const backendURL = process.env.GO_BACKEND_INTERNAL_URL?.trim();
  let token: string | undefined;
  try {
    token = (await context.client.auth?.getSession?.())?.data?.session?.access_token;
  } catch {
    token = undefined;
  }
  const input = { operation: action.data, id: id.data, ...(action.data === "delete" ? {} : { title }) };
  const go = backendURL && token ? await manageReportPresetWithGo(backendURL, token, input) : { attempted: false, ok: false };
  let resultID: string | null = null;
  if (go.attempted) {
    if (!go.ok) redirect("/operador/relatorios/montar?erro=modelo");
    resultID = go.id ?? null;
  } else {
    const result = await context.client.rpc("manage_report_preset", { p_action: action.data, p_id: id.data, p_title: title || null });
    if (result.error) redirect("/operador/relatorios/montar?erro=modelo");
    resultID = typeof result.data === "string" ? result.data : null;
  }
  revalidatePath("/operador/relatorios/montar");
  if (action.data === "delete") redirect("/operador/relatorios/montar?excluido=1");
  if (!resultID) redirect("/operador/relatorios/montar?erro=modelo");
  redirect(`/operador/relatorios/montar?modelo=${resultID}&salvo=1`);
}
