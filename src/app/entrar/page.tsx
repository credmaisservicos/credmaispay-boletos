import Image from "next/image";
import Link from "next/link";
import { isPreviewEntryAvailable, isPreviewMode } from "@/lib/preview/client";
import { LoginForm } from "./login-form";

const NOTICES: Record<string, string> = {
  convite: "O link do convite expirou ou a sessão terminou. Entre com sua senha ou peça um novo convite ao operador.",
  sessao: "Sua sessão terminou. Entre novamente para continuar.",
  configuracao: "Não foi possível conectar ao serviço de acesso. Atualize a página e, se o problema continuar, fale com a equipe CredMaisPay.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ erro?: string; email?: string }> }) {
  const { erro, email } = await searchParams;
  const notice = erro ? NOTICES[erro] : email === "confirmado" ? "E-mail atualizado com sucesso. Entre novamente usando o endereço novo." : undefined;
  const preview = await isPreviewMode();
  const showDemoEntries = isPreviewEntryAvailable();
  const productionHosts = process.env.NODE_ENV === "production";
  const storeDemoHref = demoEntryHref(productionHosts ? process.env.STORE_HOST : undefined, "loja");
  const operatorDemoHref = demoEntryHref(productionHosts ? process.env.ADMIN_HOST : undefined, "operador");

  return <main className="auth-page">
    <section className="auth-brand-panel">
      <Image src="/brand/credmaispay.png" alt="CredMaisPay" width={2170} height={725} priority />
      <div>
        <h1>Crédito claro.<br /><span>Atendimento ágil.</span></h1>
        <p>Solicitações de crediário com análise da CredMaisPay, carnê para o cliente e antecipação para a loja em um só lugar.</p>
      </div>
      <p className="!m-0 !text-xs !text-[var(--muted)]">Acesso restrito a lojas e operadores autorizados.</p>
    </section>
    <section className="auth-main">
      <div className="auth-card">
        <p className="eyebrow">CredMaisPay Boletos</p>
        <h2>Entre na sua conta</h2>
        <p>Use o acesso fornecido pelo administrador da plataforma.</p>
        {notice && <div className="auth-notice !mt-0 !mb-4" role="status">{notice}</div>}
        <LoginForm previewOnly={preview} />
        {!preview && <Link href="/recuperar-senha" className="auth-forgot-link">Esqueci minha senha</Link>}
        <Link href="/instalar" className="auth-forgot-link">Instalar no PC</Link>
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
