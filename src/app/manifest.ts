import type { MetadataRoute } from "next";

/** Installable app (PWA) for store and operator phones and desktops. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CredMaisPay Boletos",
    short_name: "CredMaisPay",
    description: "Crediário com boletos: solicitações, análise, cobrança e repasses.",
    start_url: "/inicio",
    display: "standalone",
    background_color: "#f3f5f8",
    theme_color: "#15171b",
    lang: "pt-BR",
    icons: [{ src: "/brand/credmaispay-icon.png", sizes: "512x512", type: "image/png", purpose: "any" }],
  };
}
