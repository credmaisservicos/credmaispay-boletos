import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

/** One read per request: a page can start it early (preload) and the notice reuses it. */
export const loadQueuePause = cache(async (client: SupabaseClient) =>
  client.from("platform_settings").select("queue_paused_until, queue_pause_message").eq("singleton", true).maybeSingle());

const isFuture = (iso: string) => Date.parse(iso) > Date.now();

/** Shows the stores that CredMaisPay paused the analysis queue (e.g. lunch) and until when. */
export async function QueuePauseNotice({ client }: { client: SupabaseClient }) {
  const { data } = await loadQueuePause(client);
  if (!data?.queue_paused_until || !isFuture(data.queue_paused_until)) return null;
  const until = new Intl.DateTimeFormat("pt-BR", { timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(data.queue_paused_until));
  return <div className="info-banner mb-3" role="status">A análise da CredMaisPay está pausada até {until}{data.queue_pause_message ? ` (${data.queue_pause_message})` : ""}. Você pode enviar normalmente: a fila volta a andar nesse horário.</div>;
}
