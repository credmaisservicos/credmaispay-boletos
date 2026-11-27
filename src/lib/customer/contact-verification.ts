import "server-only";
import { createHmac } from "node:crypto";

/** Separate domains bind each OTP to one contact-change request and its destination role. */
export function contactCodeHash(id: string, purpose: "new" | "old", code: string) {
  const secret = process.env.CRON_SECRET || process.env.SUPABASE_SECRET_KEY;
  if (!secret) throw new Error("Contact verification signing key unavailable");
  return createHmac("sha256", secret).update(`customer-contact:${id}:${purpose}:${code}`).digest("hex");
}

export type ContactChangeSummary = {
  id: string; channel: "phone" | "email"; target: string; status: "active" | "cancelled" | "verified";
  delivery: "pending" | "accepted" | "unknown"; expires_at: string; expired: boolean; created_at: string; finished_at: string | null;
  requires_old: boolean; own: boolean;
  actor_id?: string | null; reason?: string | null; verification_method?: string | null; evidence_reference?: string | null;
};
export type CustomerContactInfo = { phone: string; email: string | null; history: ContactChangeSummary[] };
