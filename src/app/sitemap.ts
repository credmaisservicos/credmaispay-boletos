import type { MetadataRoute } from "next";
import { publicSite, publicSitePages } from "@/lib/public-site";

export default function sitemap(): MetadataRoute.Sitemap {
  return publicSitePages.map(path => ({ url: new URL(path, publicSite).href }));
}
