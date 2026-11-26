import "server-only";
import { createHmac } from "node:crypto";

export function storeTermsCodeHash(secret: string, challenge: string, channel: "phone" | "email", code: string) {
  return createHmac("sha256", secret).update(`store-terms:${challenge}:${channel}:${code}`).digest("hex");
}
