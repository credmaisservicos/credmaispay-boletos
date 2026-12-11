import type { Metadata } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";
import { ThemeSync } from "@/components/theme-sync";
import { THEME_INIT_SCRIPT } from "@/lib/ui/theme";
import { publicSite } from "@/lib/public-site";
import "./globals.css";
import "@/styles/tokens.css";
import "@/styles/action-controls.css";
import "@/styles/record-actions.css";
import "@/styles/mono.css";
import "@/styles/skin.css";
import "@/styles/task-layout.css";
import "@/styles/list-toolbar.css";
import "@/styles/shadcn.css";
import "@/styles/credcompras-brand.css";

const manrope = localFont({ src: "./fonts/manrope-latin.woff2", weight: "200 800", variable: "--font-manrope", display: "swap" });

export const metadata: Metadata = {
  metadataBase: publicSite,
  robots: { index: false, follow: false },
  title: "CredCompras",
  description: "Análise de solicitações e acompanhamento de boletos.",
  applicationName: "CredCompras",
  icons: { icon: "/brand/credcompras.ico" },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="pt-BR" data-theme="light" className={manrope.variable} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} /></head>
      <body><ThemeSync />{children}</body>
    </html>
  );
}
