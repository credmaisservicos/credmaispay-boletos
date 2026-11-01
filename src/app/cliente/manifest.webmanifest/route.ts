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
    icons: [{ src: "/brand/credmaispay-icon.png", sizes: "512x512", type: "image/png", purpose: "any" }],
  }, { headers: { "Content-Type": "application/manifest+json" } });
}
