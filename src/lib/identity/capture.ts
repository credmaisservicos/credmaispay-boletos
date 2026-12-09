import { createHash, randomBytes } from "node:crypto";

export const CAPTURE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export const CAPTURE_LIMITS = { minFrames: 2, maxFrames: 4, maxFrameBytes: 2_500_000, maxRequestBytes: 4 * 2_500_000 + 64 * 1024 } as const;

/** Link token: 256 random bits, shown once; only its SHA-256 is stored. */
export function newCaptureToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashCaptureToken(token) };
}

export const hashCaptureToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Real type from the first bytes: the browser label is not trusted. */
export function isCaptureImage(bytes: Uint8Array) {
  return (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) || (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47);
}

export function captureImageMime(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg" as const;
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png" as const;
  return null;
}

/** What the customer sees after sending: never the verdict (it would only teach how to beat the check). */
export const CAPTURE_REASON_TEXT: Record<string, string> = {
  closed: "Este link já foi usado, venceu ou não é válido. Peça outro à loja.",
  consent_required: "Marque a autorização para continuar.",
  no_document: "Não encontramos o documento da proposta. Fale com a loja.",
  bad_images: "As fotos não puderam ser lidas. Tente de novo com boa luz.",
  busy: "O serviço está ocupado. Tente novamente em instantes com o mesmo link.",
  unavailable: "O serviço de conferência está indisponível agora. Tente novamente em instantes.",
};
