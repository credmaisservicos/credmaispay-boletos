import "server-only";
import { createHash } from "node:crypto";
import { cookies } from "next/headers";

const cookieLifetime = 15 * 60;

export const portalLinkCookieName = (applicationId: string) => `cmp_sale_portal_${applicationId}`;

export function portalLinkTokenHash(token: string | undefined) {
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? createHash("sha256").update(token).digest("hex") : null;
}

/** Keeps the one-time bearer token briefly so the store can show the same link it just sent. */
export async function rememberPortalLink(applicationId: string, token: string) {
  (await cookies()).set(portalLinkCookieName(applicationId), token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: `/loja/solicitacoes/${applicationId}/venda`,
    maxAge: cookieLifetime,
  });
}
