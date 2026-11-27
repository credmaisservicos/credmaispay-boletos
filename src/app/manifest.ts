import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { panelForHost } from "./instalar/panel-host";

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
  const admin = panelForHost(await headers()) === "operator";
  const common = { display: "standalone" as const, background_color: "#f3f5f8", theme_color: "#15171b", lang: "pt-BR", icons: ICONS };
  return admin
    ? { ...common, id: "/operador", name: "CredMaisPay Admin", short_name: "CredMais Admin", description: "Análise de crédito, cobrança, repasses e lojas do crediário.", start_url: "/operador/fila", scope: "/" }
    : {
      ...common, id: "/loja", name: "CredMaisPay Loja", short_name: "CredMais Loja",
      description: "Solicitações de crédito, vendas, cobranças e antecipações da sua loja.",
      start_url: "/loja", scope: "/loja", icons: STORE_ICONS, categories: ["finance", "business"],
      shortcuts: [{ name: "Nova solicitação", url: "/loja/solicitacoes/nova" }],
      screenshots: [
        { src: "/pwa/loja-celular.png", sizes: "390x844", type: "image/png", form_factor: "narrow", label: "Balcão da loja no celular" },
        { src: "/pwa/loja-computador.png", sizes: "1280x800", type: "image/png", form_factor: "wide", label: "Balcão da loja no computador" },
      ],
    };
}
