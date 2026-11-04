import type { SupabaseClient } from "@supabase/supabase-js";
import { Clock3 } from "lucide-react";

type AnalysisTime = { minutes: number | null; sample: number; window: "recent" | "today" | "none" };

const duration = (minutes: number) => minutes < 1 ? "menos de 1 min" : minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;

/** "Tempo médio de análise agora": median computed in the database over the last hours (or today). */
export async function AnalysisTimeNote({ client }: { client: SupabaseClient }) {
  const { data } = await client.rpc("analysis_time_now");
  const time = data as AnalysisTime | null;
  if (!time || time.minutes === null) return null;
  return <p className="analysis-time" role="status"><Clock3 size={13} aria-hidden /> Tempo médio de análise agora: <strong>{duration(time.minutes)}</strong>
    <small>{time.window === "recent" ? `mediana de ${time.sample} decisões das últimas 3 horas` : `mediana de ${time.sample} decisão(ões) de hoje`}</small></p>;
}
