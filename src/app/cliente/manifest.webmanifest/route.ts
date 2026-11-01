/** Installable customer app (opens straight in the customer area). */
export function GET() {
  return Response.json({
    name: "CredMaisPay — Minhas compras",
    short_name: "CredMaisPay",
    description: "Parcelas, boletos, contrato, pagamentos e atendimento do seu crediário.",
    start_url: "/cliente/inicio",
    scope: "/cliente",
    display: "standalone",
    background_color: "#f3f6fb",
    theme_color: "#0867f2",
    lang: "pt-BR",
    icons: [
      { src: "/brand/app-icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/brand/app-icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/brand/app-icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    id: "/cliente/inicio",
  }, { headers: { "Content-Type": "application/manifest+json" } });
}
