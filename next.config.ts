import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Self-contained server for the Docker image (see Dockerfile).
  output: "standalone",
  // Public sandbox preview uses the same app on the store and operator hosts.
  allowedDevOrigins: ["credcompras.com", "admin.credcompras.com"],
  outputFileTracingIncludes: {
    "/operador/configuracoes/contratos-loja": ["./docs/contratos/lojas/*.md"],
    "/operador/configuracoes/contratos-loja/minutas": ["./docs/contratos/minutas/*.pdf"],
  },
  // The panels must never be embedded in another site (clickjacking).
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ...(process.env.NODE_ENV === "production" ? [{ key: "Strict-Transport-Security", value: "max-age=31536000" }] : []),
      ],
    }, ...["/c/:token*", "/pagar/:token*", "/ficha/:slug*", "/cliente/link"].map(source => ({
      source,
      headers: [
        { key: "X-Robots-Tag", value: "noindex, nofollow" },
        { key: "Cache-Control", value: "private, no-store" },
        { key: "Referrer-Policy", value: "no-referrer" },
      ],
    })), {
      // Facial capture: secret link; the camera is allowed only on this page and the link is never cached or referred.
      source: "/identidade/:token*",
      headers: [
        { key: "X-Robots-Tag", value: "noindex, nofollow" },
        { key: "Cache-Control", value: "private, no-store" },
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "Permissions-Policy", value: "camera=(self)" },
      ],
    }, {
      source: "/enviar/:token*",
      headers: [
        { key: "X-Robots-Tag", value: "noindex, nofollow" },
        { key: "Cache-Control", value: "private, no-store" },
        { key: "Referrer-Policy", value: "no-referrer" },
      ],
    }];
  },
  async redirects() {
    return ["/site-crediario", "/site-crediario/index.html"].map(source => ({
      source, destination: "/crediario-digital", permanent: true,
    }));
  },
  experimental: {
    agentUpgrade: "security",
    // Revisiting a page (tabs, back/forward) within 30 s is instant; actions with revalidatePath and the live refresh still clear it.
    staleTimes: { dynamic: 30 },
    serverActions: {
      bodySizeLimit: "6mb",
    },
  },
  turbopack: {
    rules: {
      "*.css": {
        condition: { not: { path: /\.module\.css$/ } },
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
