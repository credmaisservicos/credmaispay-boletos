import type { SupabaseClient } from "@supabase/supabase-js";
import { Users } from "lucide-react";

/** Shows which street team seller (and coordinator) brought the customer of an application, when any. */
export async function FieldAgentNote({ client, applicationId }: { client: SupabaseClient; applicationId: string }) {
  const { data: application } = await client.from("applications").select("field_agent_id").eq("id", applicationId).maybeSingle();
  if (!application?.field_agent_id) return null;
  const { data: agent } = await client.from("field_agents").select("full_name, kind, coordinator_id").eq("user_id", application.field_agent_id).maybeSingle();
  if (!agent) return null;
  const { data: coordinator } = agent.coordinator_id
    ? await client.from("field_agents").select("full_name").eq("user_id", agent.coordinator_id).maybeSingle()
    : { data: null };
  return <p className="info-banner" role="note"><Users size={14} className="mr-1 inline" />Cliente trazido pela equipe de rua: <strong>{agent.full_name}</strong>{agent.kind === "coordinator" ? " (coordenador)" : coordinator ? ` · equipe de ${coordinator.full_name}` : ""}.</p>;
}
