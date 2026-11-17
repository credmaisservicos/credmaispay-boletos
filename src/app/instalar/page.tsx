import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { InstallApp } from "@/app/cliente/install-app";

export const metadata: Metadata = {
  title: "Instalar CredMaisPay no computador",
  description: "Abra o painel CredMaisPay como aplicativo no computador usando o Chrome ou o Microsoft Edge.",
};

export default function InstallPage() {
  return <main className="auth-page">
    <section className="auth-brand-panel">
      <Image src="/brand/credmaispay.png" alt="CredMaisPay" width={2170} height={725} priority />
      <div>
        <h1>Seu painel,<br /><span>um clique de distância.</span></h1>
        <p>Instale o CredMaisPay no computador para abrir o painel em uma janela própria, sem precisar procurar a aba no navegador.</p>
      </div>
      <p className="!m-0 !text-xs !text-[var(--muted)]">A instalação usa o navegador e mantém o painel atualizado pela internet.</p>
    </section>
    <section className="auth-main">
      <div className="auth-card">
        <p className="eyebrow">Instalação no computador</p>
        <h2>Use como aplicativo</h2>
        <p>Abra esta página no Google Chrome ou no Microsoft Edge. O endereço atual define se o atalho abrirá o painel da loja ou do operador.</p>
        <InstallApp variant="card" title="Instalar neste computador" text="Abre o painel em uma janela própria." />
        <div className="mt-7 grid gap-5 text-[13px] leading-6">
          <section aria-labelledby="install-chrome">
            <h3 id="install-chrome" className="font-bold">Google Chrome</h3>
            <p className="mt-1 text-[var(--muted)]">Menu ⋮ → <strong>Transmitir, salvar e compartilhar</strong> → <strong>Instalar página como app</strong> → <strong>Instalar</strong>.</p>
          </section>
          <section aria-labelledby="install-edge">
            <h3 id="install-edge" className="font-bold">Microsoft Edge</h3>
            <p className="mt-1 text-[var(--muted)]">Menu ⋯ → <strong>Mais ferramentas</strong> → <strong>Aplicativos</strong> → <strong>Instalar este site como um aplicativo</strong>.</p>
          </section>
        </div>
        <p className="form-microcopy mt-5">Para instalar os dois painéis, repita os passos no endereço de acesso da loja e no endereço de acesso do operador.</p>
        <Link href="/entrar" className="auth-forgot-link">Voltar ao login</Link>
      </div>
    </section>
  </main>;
}
