import Image from "next/image";
import Link from "next/link";
import { isPreviewEntryAvailable, isPreviewMode } from "@/lib/preview/client";
import { LoginForm } from "./login-form";

const NOTICES: Record<string, string> = {
  convite: "O link não está mais disponível. Entre se já tiver senha. Se ainda não recebeu acesso, peça um novo convite ao responsável pela conta.",
  sessao: "Sua sessão terminou. Entre novamente para continuar.",
  configuracao: "Não foi possível conectar ao serviço de acesso. Atualize a página e, se o problema continuar, fale com a equipe CredMaisPay.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ erro?: string; email?: string }> }) {
  const { erro, email } = await searchParams;
  const loginError = erro && Object.hasOwn(NOTICES, erro) ? NOTICES[erro] : undefined;
  const notice = loginError ?? (email === "confirmado" ? "E-mail atualizado. Entre com o endereço novo." : undefined);
  const preview = await isPreviewMode();
  const showDemoEntries = isPreviewEntryAvailable();
  const productionHosts = process.env.NODE_ENV === "production";
  const storeDemoHref = demoEntryHref(productionHosts ? process.env.STORE_HOST : undefined, "loja");
  const operatorDemoHref = demoEntryHref(productionHosts ? process.env.ADMIN_HOST : undefined, "operador");

  return <main className="auth-page">
    <section className="auth-brand-panel">
      <Image src="/brand/credmaispay.png" alt="CredMaisPay" width={2170} height={725} priority />
    </section>
    <section className="auth-main">
      <div className="auth-card">
        <h1>Entrar na CredMaisPay</h1>
        <p>Acesso para lojas e operadores.</p>
        <LoginForm key={notice} previewOnly={preview} notice={notice} noticeIsError={Boolean(loginError)} />
        <div className="auth-links">
          {!preview && <Link href="/recuperar-senha" className="auth-forgot-link">Esqueci minha senha</Link>}
          <Link href="/instalar" className="auth-forgot-link">Instalar no PC</Link>
        </div>
        {showDemoEntries ? <div className="auth-preview-entries">
          <p>Demonstração somente leitura, sem senha e com dados totalmente fictícios:</p>
          <Link href={storeDemoHref} prefetch={false} className="auth-preview-link auth-preview-account">
            <span className="auth-preview-account-info"><strong>DEMO · Loja responsável</strong><small>Loja Demonstração</small><small>previa@lojaexemplo.com.br</small></span>
            <span className="auth-preview-account-action">Abrir painel</span>
          </Link>
          <Link href={operatorDemoHref} prefetch={false} className="auth-preview-link auth-preview-account">
            <span className="auth-preview-account-info"><strong>DEMO · Operador</strong><small>CredMaisPay</small><small>operador@credmaispay.exemplo</small></span>
            <span className="auth-preview-account-action">Abrir painel</span>
          </Link>
          <p className="auth-preview-summary">A loja tem 8 clientes, solicitações em vários status e 2 vendas concluídas com parcelas e repasses fictícios. Nenhuma alteração, cobrança ou mensagem é enviada.</p>
        </div> : null}
        <p className="form-microcopy mt-4 text-center">Ao entrar, você concorda com os <Link href="/termos" className="underline">Termos de uso</Link> e a <Link href="/privacidade" className="underline">Política de privacidade</Link>.</p>
      </div>
    </section>
  </main>;
}

function demoEntryHref(host: string | undefined, role: "loja" | "operador") {
  const path = `/previa?papel=${role}`;
  return host ? `https://${host}${path}` : path;
}
