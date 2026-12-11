import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { InstallApp } from "@/app/cliente/install-app";
import { AuthCard } from "../entrar/auth-card";
import { panelForHost } from "./panel-host";

export const metadata: Metadata = {
  title: "Instalar o aplicativo no computador",
  description: "Abra o painel como aplicativo no computador usando o Chrome ou o Microsoft Edge.",
};

export default async function InstallPage() {
  const list = await headers();
  const operator = panelForHost(list) === "operator";
  const panel = operator ? "painel do operador" : "painel da loja";
  const userAgent = list.get("user-agent") ?? "";
  const desktop = !/iphone|ipad|ipod|android/i.test(userAgent);
  const edge = desktop && /edg(?:e)?\//i.test(userAgent);
  const chrome = desktop && !edge && /chrome\//i.test(userAgent) && !/opr\//i.test(userAgent);

  return <AuthCard title={`Instalar o ${panel}`} description="Crie um atalho para abrir este painel em uma janela própria.">
    <InstallApp variant="card" setupPage operator={operator} title={operator ? "Instalar CredMaisPay" : "Instalar CredCompras"} text="Usa o instalador do seu navegador." />
    <Link href="/entrar" className="button-secondary mt-3 w-full" target="_blank" rel="noopener">Abrir no navegador</Link>
    <div className="mt-6 grid gap-3 border-t border-[var(--line)] pt-4 text-sm">
      <p className="text-muted">Se o botão Instalar não aparecer, adicione o painel pelo menu do navegador.</p>
      <details open={chrome}>
        <summary className="disclosure-button cursor-pointer font-semibold">Google Chrome</summary>
        <p className="mt-1 text-muted">Abra o menu ⋮. Selecione <strong>Transmitir, salvar e compartilhar</strong>, depois <strong>Instalar página como app</strong> e <strong>Instalar</strong>.</p>
      </details>
      <details open={edge}>
        <summary className="disclosure-button cursor-pointer font-semibold">Microsoft Edge</summary>
        <p className="mt-1 text-muted">Abra o menu ⋯. Selecione <strong>Mais ferramentas</strong>, depois <strong>Aplicativos</strong> e <strong>Instalar este site como um aplicativo</strong>.</p>
      </details>
    </div>
  </AuthCard>;
}
