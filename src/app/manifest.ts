import type { MetadataRoute } from "next";
import { headers } from "next/headers";

const ICONS: MetadataRoute.Manifest["icons"] = [
  { src: "/brand/app-icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
  { src: "/brand/app-icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
  { src: "/brand/app-icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  { src: "/brand/credmaispay-icon.png", sizes: "512x512", type: "image/png", purpose: "any" },
];
const STORE_ICONS: MetadataRoute.Manifest["icons"] = [
  { src: "/brand/app-icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
  { src: "/brand/app-icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
  { src: "/brand/app-icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
];

/**
 * Installable app (PWA, also packaged for Google Play) for the panels. The admin host gives the operator app and any
 * other host the store app, so each one installs as its own app. The customer app has its own manifest under /cliente.
 */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const list = await headers();
  const host = (list.get("x-forwarded-host") ?? list.get("host") ?? "").split(",")[0].trim().split(":")[0].toLowerCase();
  const admin = !!process.env.ADMIN_HOST && host === process.env.ADMIN_HOST.toLowerCase();
  const common = { display: "standalone" as const, background_color: "#f3f5f8", theme_color: "#15171b", lang: "pt-BR", icons: ICONS };
  return admin
    ? { ...common, id: "/operador", name: "CredMaisPay Admin", short_name: "CredMais Admin", description: "Análise de crédito, cobrança, repasses e lojas do crediário.", start_url: "/operador/fila", scope: "/" }
    : { ...common, id: "/loja", name: "CredMaisPay Loja", short_name: "CredMais Loja", description: "Vendas no crediário, fichas, cobrança e repasses da sua loja.", start_url: "/loja", scope: "/", icons: STORE_ICONS };
}
