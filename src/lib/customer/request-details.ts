import "server-only";
import { customerRpc } from "@/lib/customer/session";

export type RequestEvent = { id: string; request_id: string; actor_kind: "customer" | "operator" | "system"; event_type: string; body: string | null; created_at: string };
export type CustomerAttachment = { id: string; request_id: string; mime_type: string; file_size_bytes: number; created_at: string; superseded_by: string | null; storage_removed_at: string | null };
export type RequestDetails = { events: RequestEvent[]; attachments: CustomerAttachment[] };

export async function customerRequestDetails(token: string | null) {
  return token ? customerRpc<RequestDetails>("customer_request_details", { p_token: token }) : null;
}
