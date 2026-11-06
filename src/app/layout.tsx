import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ThemeSync } from "@/components/theme-sync";
import { THEME_INIT_SCRIPT } from "@/lib/ui/theme";
import "./globals.css";
import "@/styles/action-controls.css";
import "@/styles/record-actions.css";

export const metadata: Metadata = {
  title: "CredMaisPay Boletos",
  description: "Análise de solicitações e acompanhamento de boletos.",
  applicationName: "CredMaisPay Boletos",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="pt-BR" data-theme="light" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} /></head>
      <body><ThemeSync />{children}</body>
    </html>
  );
}
