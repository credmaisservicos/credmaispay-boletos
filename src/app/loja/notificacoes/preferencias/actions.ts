"use server";

import { redirect } from "next/navigation";
import { isPreviewMode } from "@/lib/preview/client";
import { requireStore } from "@/lib/store/context";
import { storeNoticeChannel, storeNoticePreferences } from "@/lib/store/notification-preferences";

const path = "/loja/notificacoes/preferencias";

export async function saveStoreNotificationPreference(form: FormData) {
  const { client, membership, storeId } = await requireStore(true);
  if (await isPreviewMode()) redirect(path);
  const expectedUnit = form.get("unidade");
  const kind = form.get("tipo");
  const channel = storeNoticeChannel(form.get("canal"));
  const enabled = form.get("ativar");
  const option = storeNoticePreferences(membership).find(item => item.kind === kind);
  if (expectedUnit !== storeId || !option?.channels.some(value => value === channel) || !channel || (enabled !== "sim" && enabled !== "nao")) {
    redirect(`${path}?erro=1`);
  }
  const { data, error } = await client.rpc("set_store_notification_preference", {
    p_expected_store_id: storeId, p_kind: option.kind, p_channel: channel, p_enabled: enabled === "sim",
  });
  redirect(`${path}?${error || data !== true ? "erro=1" : "salvo=1"}`);
}
