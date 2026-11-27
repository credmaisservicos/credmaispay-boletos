import type { Metadata } from "next";

export const publicSite = new URL("https://crediario.sejacredmais.com");
export const publicSitePages = ["/crediario-digital", "/lojas", "/privacidade", "/termos"] as const;

export function indexPublicPage(path: (typeof publicSitePages)[number]): Metadata {
  return { robots: { index: true, follow: true }, alternates: { canonical: path } };
}
