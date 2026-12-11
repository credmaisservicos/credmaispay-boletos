import type { MetadataRoute } from "next";

export const CRED_COMPRAS_ORIGIN = "https://credcompras.com";

export const credComprasIcons = [
  { src: "/brand/credcompras-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
  { src: "/brand/credcompras-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
  { src: "/brand/credcompras-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
] satisfies NonNullable<MetadataRoute.Manifest["icons"]>;
