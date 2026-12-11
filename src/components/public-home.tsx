import { readFile } from "node:fs/promises";
import path from "node:path";
import Script from "next/script";

// The marketing site's standalone stylesheet is isolated to this public component.
/* eslint-disable @next/next/no-css-tags */
export async function PublicHome() {
  const html = await readFile(path.join(process.cwd(), "public/credcompras-site/index.html"), "utf8");
  const body = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i)?.[1];
  if (!body) throw new Error("O HTML p\u00fablico da CredCompras est\u00e1 incompleto.");
  const storeOrigin = `https://${process.env.STORE_HOST || "loja.credcompras.com"}`;
  const customerOrigin = `https://${process.env.CUSTOMER_HOST || "cliente.credcompras.com"}`;
  const apiOrigin = new URL(process.env.PUBLIC_API_URL || "https://api.credcompras.com").origin;
  const content = body.replaceAll("./assets/", "/credcompras-site/assets/")
    .replaceAll("https://loja.credcompras.com", storeOrigin)
    .replaceAll("https://cliente.credcompras.com", customerOrigin)
    .replaceAll("https://api.credcompras.com", apiOrigin);

  return <>
    <link rel="preload" href="/credcompras-site/assets/fonts/inter.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
    <link rel="stylesheet" href="/credcompras-site/styles.css?v=orange-ice-20" />
    <div dangerouslySetInnerHTML={{ __html: content }} />
    <Script src="/credcompras-site/main.js" strategy="afterInteractive" />
  </>;
}
