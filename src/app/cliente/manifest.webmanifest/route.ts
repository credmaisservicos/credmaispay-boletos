/** Installable customer app (opens straight in the customer area). */
export function GET() {
  return Response.json({
    name: "Cliente CredMaisPay",
    short_name: "CredMaisPay",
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
    icons: [
      { src: "/brand/app-icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/brand/app-icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/brand/app-icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    id: "/cliente/inicio",
  }, { headers: { "Content-Type": "application/manifest+json" } });
}
