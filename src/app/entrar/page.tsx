import Link from "next/link";
import { payoutNoticeUnit } from "@/lib/auth/payout-notice-target";
import { isPreviewEntryAvailable, isPreviewMode } from "@/lib/preview/client";
import { LoginForm } from "./login-form";
import { AuthCard } from "./auth-card";

const NOTICES: Record<string, string> = {
  convite: "O link de convite está indisponível. Se já criou a senha, entre normalmente. Para definir uma senha, use “Esqueci minha senha” com o e-mail que recebeu o convite. Se o link não chegar, fale com a CredMaisPay.",
  sessao: "Sua sessão terminou. Entre novamente para continuar.",
  configuracao: "Não foi possível conectar ao serviço de acesso. Atualize a página e, se o problema continuar, fale com a equipe CredMaisPay.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ erro?: string; email?: string; unidade_aviso?: string | string[] }> }) {
  const { erro, email, unidade_aviso } = await searchParams;
  const loginError = erro && Object.hasOwn(NOTICES, erro) ? NOTICES[erro] : undefined;
  const notice = loginError ?? (email === "confirmado" ? "E-mail atualizado. Entre com o endereço novo." : undefined);
  const preview = await isPreviewMode();
  const showDemoEntries = isPreviewEntryAvailable();
  const productionHosts = process.env.NODE_ENV === "production";
  const storeDemoHref = demoEntryHref(productionHosts ? process.env.STORE_HOST : undefined, "loja");
  const operatorDemoHref = demoEntryHref(productionHosts ? process.env.ADMIN_HOST : undefined, "operador");

  return <AuthCard title="Entrar na CredMaisPay" description="Acesso para lojas e operadores.">
    <LoginForm key={notice} previewOnly={preview} notice={notice} noticeIsError={Boolean(loginError)} unitNoticeId={payoutNoticeUnit(unidade_aviso)} />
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
  </AuthCard>;
}

function demoEntryHref(host: string | undefined, role: "loja" | "operador") {
  const path = `/previa?papel=${role}`;
  return host ? `https://${host}${path}` : path;
}
