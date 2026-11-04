"use server";

import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { customerRpc, customerToken } from "@/lib/customer/session";
import { vapidPublicKey } from "@/lib/push/send";

const endpointSchema = z.url().max(1000).refine((input) => input.startsWith("https://"));
const subscriptionSchema = z.object({
  endpoint: endpointSchema,
  keys: z.object({ p256dh: z.string().regex(/^[A-Za-z0-9_-]{40,200}={0,2}$/), auth: z.string().regex(/^[A-Za-z0-9_-]{10,60}={0,2}$/) }),
});
type Area = "store" | "operator" | "customer";

/** Staff of the area the toggle was shown in; the database takes the area and store from the membership. */
async function staffClient(area: Area) {
  const context = await getAccessContext();
  if (!context?.membership?.active) return null;
  const role = context.membership.role;
  if (area === "operator" ? role !== "operator" : !["store_admin", "store_staff"].includes(role)) return null;
  return context.client;
}

/** Registers this device for Web Push. Returns false when it could not be saved. */
export async function savePushSubscription(area: Area, subscription: unknown) {
  const parsed = subscriptionSchema.safeParse(subscription);
  if (!vapidPublicKey() || !parsed.success) return false;
  const { endpoint, keys } = parsed.data;
  if (area === "customer") {
    const token = await customerToken();
    return !!token && (await customerRpc<boolean>("customer_push_subscribe", { p_token: token, p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth })) === true;
  }
  const client = await staffClient(area);
  if (!client) return false;
  const { error } = await client.rpc("push_subscribe", { p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth });
  return !error;
}

/** Removes this device (only the caller's own subscription). */
export async function removePushSubscription(area: Area, endpoint: unknown) {
  const parsed = endpointSchema.safeParse(endpoint);
  if (!parsed.success) return;
  if (area === "customer") {
    const token = await customerToken();
    if (token) await customerRpc("customer_push_unsubscribe", { p_token: token, p_endpoint: parsed.data });
    return;
  }
  const client = await staffClient(area);
  // RLS limits the delete to the signed-in user's rows.
  if (client) await client.from("push_subscriptions").delete().eq("endpoint", parsed.data);
}
