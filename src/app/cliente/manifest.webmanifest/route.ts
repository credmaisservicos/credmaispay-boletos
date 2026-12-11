import { credComprasIcons } from "@/lib/credcompras";

/** Installable customer app (opens straight in the customer area). */
export function GET() {
  return Response.json({
    name: "CredCompras Cliente",
    short_name: "CredCompras",
    description: "Parcelas, boletos, contrato, pagamentos e atendimento do seu crediário.",
    start_url: "/cliente/inicio",
    scope: "/cliente",
    display: "standalone",
    background_color: "#f3f6fb",
    theme_color: "#0a0a0a",
    lang: "pt-BR",
    categories: ["finance", "business"],
    shortcuts: [{ name: "Pagar parcela", url: "/cliente/pagamentos" }],
    screenshots: [
      { src: "/pwa/cliente-celular.png", sizes: "390x844", type: "image/png", form_factor: "narrow", label: "App do cliente no celular" },
      { src: "/pwa/cliente-computador.png", sizes: "1280x800", type: "image/png", form_factor: "wide", label: "App do cliente no computador" },
    ],
    icons: credComprasIcons,
    id: "/cliente/inicio",
  }, { headers: { "Content-Type": "application/manifest+json" } });
}
