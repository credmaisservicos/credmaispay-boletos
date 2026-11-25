"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireStoreCan } from "@/lib/store/context";
import { customerRpc, customerToken } from "@/lib/customer/session";
import { agendaFilters, agendaHref, AGENDA_KINDS } from "@/lib/store/agenda.mjs";
import { validModuleDate } from "@/lib/store-modules";
import { customerTimelineKind } from "@/lib/customer/timeline.mjs";
import { todayInBrazil } from "@/lib/ui/labels";

const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();

export async function saveAgendaContact(form: FormData) {
  const { client } = await requireStoreCan("agenda_editar");
  const filters = agendaFilters(Object.fromEntries(["pagina","q","tipo","periodo"].map(key=>[key,text(form,key)]))), back = agendaHref(filters, filters.page);
  const kind = text(form,"kind"), id = text(form,"id"), key = text(form,"request_key"), version = text(form,"version");
  const result = text(form,"result"), date = text(form,"next_on");
  if (!Object.hasOwn(AGENDA_KINDS,kind) || !z.uuid().safeParse(id).success || !z.uuid().safeParse(key).success || !/^[a-f0-9]{32}$/.test(version) || result.length < 3 || result.length > 500 || (date && (!validModuleDate(date) || date < todayInBrazil() || date > "2099-12-31")) || (kind === "quotation_expiry" && !date)) redirect(`${back}&erro=campos`);
  const { error } = await client.rpc("store_agenda_contact",{p_kind:kind,p_id:id,p_version:version,p_request_key:key,p_result:result,p_next_on:date||null});
  if (error) redirect(`${back}&erro=${error.code === "40001" ? "versao" : "salvar"}`);
  for (const path of ["/loja/agenda","/loja/orcamentos","/loja/pos-venda"]) revalidatePath(path);
  redirect(`${back}&salvo=1`);
}

export async function readTimelineEvent(form: FormData) {
  const token = await customerToken();
  if (!token) redirect("/cliente");
  const key=text(form,"event_key"),at=text(form,"event_at"),operation=text(form,"operation");
  const search = new URLSearchParams({tipo:customerTimelineKind(text(form,"tipo"))});
  if (text(form,"novidades")==="1") search.set("novidades","1");
  const page=Number(text(form,"pagina"));
  if (Number.isSafeInteger(page) && page>1 && page<=1000000) search.set("pagina",String(page));
  const result = key.length<=100 && Number.isFinite(Date.parse(at)) && ["read","unread"].includes(operation)
    ? await customerRpc<string>("customer_timeline_read",{p_token:token,p_key:key,p_event_at:at,p_read:operation==="read"}) : "invalid";
  if (result==="invalid_session") redirect("/cliente");
  for (const path of ["/cliente/historico","/cliente/avisos"]) revalidatePath(path);
  search.set(result==="ok"?"atualizado":"erro","1");
  redirect(`/cliente/historico?${search}`);
}
