import { createHmac } from "node:crypto";

export function fieldQueueKey(agentId, secret = process.env.SUPABASE_SECRET_KEY) {
  if (!secret) return null;
  return createHmac("sha256", secret).update(`credmaispay:field-queue:v1:${agentId}`).digest("hex");
}
