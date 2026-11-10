import type { Metadata } from "next";
import { Geist } from "next/font/google";
import type { ReactNode } from "react";
import { ThemeSync } from "@/components/theme-sync";
import { THEME_INIT_SCRIPT } from "@/lib/ui/theme";
import "./globals.css";
import "@/styles/action-controls.css";
import "@/styles/record-actions.css";
import "@/styles/mono.css";

const geist = Geist({ subsets: ["latin"], variable: "--font-geist", display: "swap" });

export const metadata: Metadata = {
  title: "CredMaisPay Boletos",
  description: "Análise de solicitações e acompanhamento de boletos.",
  applicationName: "CredMaisPay Boletos",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="pt-BR" data-theme="light" className={geist.variable} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} /></head>
      <body><ThemeSync />{children}</body>
    </html>
  );
}
