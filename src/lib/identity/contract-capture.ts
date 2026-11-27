import "server-only";
import { CAPTURE_TOKEN_PATTERN, hashCaptureToken } from "@/lib/identity/capture";

export const CONTRACT_IDENTITY_BUCKET = "contract-identity";
export const CONTRACT_IDENTITY_MAX_AGE = 72 * 60 * 60;
export const CONTRACT_IDENTITY_ARTIFACTS = ["document", "document-back", "frame-0", "frame-1", "frame-2"] as const;
export const CONTRACT_IDENTITY_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function contractIdentityMime(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  return PNG_SIGNATURE.every((byte, index) => bytes[index] === byte) ? "image/png" : null;
}

export function isContractIdentityArtifactPath(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const [id, name, extra] = value.split("/");
  return CONTRACT_IDENTITY_ID.test(id) && extra === undefined && CONTRACT_IDENTITY_ARTIFACTS.some((artifact) => artifact === name);
}

export const contractIdentityCaptureEnabled = () => process.env.CONTRACT_IDENTITY_CAPTURE_ENABLED === "1";

export const contractIdentityCookie = (token: string) => `${process.env.NODE_ENV === "production" ? "__Host-" : ""}cmp-identity-${hashCaptureToken(token).slice(0, 24)}`;
export const contractIdentityCookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: CONTRACT_IDENTITY_MAX_AGE,
});

export function contractIdentityChallenge(request: Request, token: string) {
  const prefix = `${contractIdentityCookie(token)}=`;
  const cookie = request.headers.get("cookie")?.split(";").map((part) => part.trim()).find((part) => part.startsWith(prefix));
  const challenge = cookie?.slice(prefix.length);
  return challenge && CAPTURE_TOKEN_PATTERN.test(challenge) ? challenge : null;
}
