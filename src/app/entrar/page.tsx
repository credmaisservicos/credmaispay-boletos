import Link from "next/link";
import { isPreviewEntryAvailable, isPreviewMode } from "@/lib/preview/client";
import { AuthCard } from "./auth-card";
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

  return <AuthCard title="Entre na sua conta" description="Use o e-mail e a senha do seu acesso profissional.">
    <LoginForm key={notice} previewOnly={preview} notice={notice} noticeIsError={Boolean(loginError)} />
    {!preview && <Link href="/recuperar-senha" className="auth-forgot-link">Esqueci minha senha</Link>}
    {showDemoEntries && <details className="auth-preview-entries" open={preview}>
      <summary className="disclosure-button cursor-pointer text-sm font-semibold">Demonstração dos painéis</summary>
      <p className="mt-2">Acesse dados fictícios em modo de leitura, sem senha.</p>
      <Link href={storeDemoHref} prefetch={false} className="auth-preview-link">Abrir demonstração da loja</Link>
      <Link href={operatorDemoHref} prefetch={false} className="auth-preview-link">Abrir demonstração do operador</Link>
    </details>}
    <footer className="mt-6 border-t border-[var(--line)] pt-4 text-xs text-muted">
      <details>
        <summary className="disclosure-button cursor-pointer font-semibold">Ajuda com o acesso</summary>
        <p className="mt-2">Peça um convite ao responsável pela conta ou unidade.</p>
        <Link href="/instalar" className="auth-forgot-link">Instalar no PC</Link>
      </details>
      <p className="mt-4">Ao entrar, você concorda com os <Link href="/termos" className="underline">Termos de uso</Link> e a <Link href="/privacidade" className="underline">Política de privacidade</Link>.</p>
    </footer>
  </AuthCard>;
}

function demoEntryHref(host: string | undefined, role: "loja" | "operador") {
  const path = `/previa?papel=${role}`;
  return host ? `https://${host}${path}` : path;
}
