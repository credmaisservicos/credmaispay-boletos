import type { Metadata } from "next";

export const publicSite = new URL(process.env.PUBLIC_SITE_URL || "https://credcompras.com");
export const publicSitePages = ["/", "/crediario-digital", "/lojas", "/desenvolvedores", "/privacidade", "/termos"] as const;

export function indexPublicPage(path: (typeof publicSitePages)[number]): Metadata {
  return { robots: { index: true, follow: true }, alternates: { canonical: path } };
}
