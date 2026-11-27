import type { MetadataRoute } from "next";
import { publicSite } from "@/lib/public-site";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", disallow: ["/api/", "/c/", "/enviar/", "/ficha/", "/identidade/", "/pagar/"] },
    sitemap: new URL("/sitemap.xml", publicSite).href,
  };
}
