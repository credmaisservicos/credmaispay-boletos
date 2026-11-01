import Image from "next/image";
import Link from "next/link";
import { isPreviewMode } from "@/lib/preview/client";
import { LoginForm } from "./login-form";

const NOTICES: Record<string, string> = {
  convite: "O link do convite expirou ou a sessão terminou. Entre com sua senha ou peça um novo convite ao operador.",
  sessao: "Sua sessão terminou. Entre novamente para continuar.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const { erro } = await searchParams;
  const notice = erro ? NOTICES[erro] : undefined;
  const preview = isPreviewMode();

  return <main className="auth-page">
    <section className="auth-brand-panel">
      <Image src="/brand/credmaispay.png" alt="CredMaisPay" width={2170} height={725} priority />
      <div>
        <h1>Crédito claro.<br /><span>Atendimento ágil.</span></h1>
        <p>Solicitações de crediário com análise da CredMaisPay, carnê para o cliente e repasses para a loja em um só lugar.</p>
      </div>
      <p className="!m-0 !text-xs !text-[#93a3b9]">Acesso restrito a lojas e operadores autorizados.</p>
    </section>
    <section className="auth-main">
      <div className="auth-card">
        <p className="eyebrow">CredMaisPay Boletos</p>
        <h2>Entre na sua conta</h2>
        <p>Use o acesso fornecido pelo administrador da plataforma.</p>
        {notice && <div className="auth-notice !mt-0 !mb-4" role="status">{notice}</div>}
        <LoginForm />
        <Link href="/recuperar-senha" className="auth-forgot-link">Esqueci minha senha</Link>
        {preview ? <div className="auth-preview-entries">
          <p>Acessos locais de demonstração, sem senha e sem Supabase. Dados totalmente fictícios:</p>
          <Link href="/loja" className="auth-preview-link auth-preview-account">
            <span className="auth-preview-account-info"><strong>Loja · Responsável</strong><small>Loja Exemplo Centro</small><small>previa@lojaexemplo.com.br</small></span>
            <span className="auth-preview-account-action">Abrir painel</span>
          </Link>
          <Link href="/operador/fila" className="auth-preview-link auth-preview-account">
            <span className="auth-preview-account-info"><strong>Operador · Administrador</strong><small>CredMaisPay</small><small>operador@credmaispay.exemplo</small></span>
            <span className="auth-preview-account-action">Abrir painel</span>
          </Link>
          <p className="auth-preview-summary">A loja tem 8 clientes, solicitações em vários status e 2 vendas concluídas com parcelas e repasses fictícios.</p>
        </div> : <Link href="/demo" className="auth-preview-link">Explorar prévia interativa</Link>}
        <p className="form-microcopy mt-4 text-center">Ao entrar, você concorda com os <Link href="/termos" className="underline">Termos de uso</Link> e a <Link href="/privacidade" className="underline">Política de privacidade</Link>.</p>
      </div>
    </section>
  </main>;
}
