import type { Metadata } from "next";
import { CredComprasIdentity } from "@/components/credcompras-identity";
import Link from "next/link";
import { connection } from "next/server";
import { readPublicRpc } from "@/lib/supabase/public-rpc-view";
import { ErrorNote } from "@/components/ui";
import { formatDateTime } from "@/lib/ui/labels";

export const metadata: Metadata = { title: "Acompanhar cadastro · CredCompras", robots: { index: false, follow: false } };

type SignupStatus = { found: boolean; name?: string; status?: string; submitted_at?: string; reviewed_at?: string | null; reason?: string | null; revision?: boolean };

const STEPS = [
  { id: "sent", label: "Cadastro enviado" },
  { id: "review", label: "Em análise pela CredCompras" },
  { id: "decision", label: "Decisão" },
  { id: "access", label: "Criar senha e entrar no painel" },
];

/** Public status of a store signup, opened from the link sent by e-mail after submitting. Shows no submitted data. */
export default async function StoreSignupTrackingPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ enviado?: string }> }) {
  await connection();
  const { token } = await params;
  const justSent = (await searchParams).enviado === "1";
  const lookup = /^[A-Za-z0-9_-]{32}$/.test(token) ? await readPublicRpc<SignupStatus>("store_signup_public_status", { p_token: token }) : null;
  const result = (lookup?.status === "ok" ? lookup.data : null) ?? { found: false };
  const status = result.status ?? "pending";
  // Index of the current step in STEPS for each signup status.
  const current = status === "approved" ? 3 : status === "pending" ? 1 : 2;

  return <main className="signup-page">
    <header className="signup-top"><Link href="/crediario-digital"><CredComprasIdentity size="md" /></Link></header>
    <div className="page-content signup-content">
      <div className="page-heading"><div><h1>Acompanhar cadastro</h1>
        {result.found && <p>{result.name ? `Loja ${result.name}` : "Sua loja"} · enviado {result.submitted_at ? formatDateTime(result.submitted_at) : ""}{result.revision ? " · correção enviada" : ""}</p>}</div></div>
      {lookup?.status === "unavailable" ? <ErrorNote retry>Não foi possível consultar o andamento. Tente usar este mesmo link novamente.</ErrorNote>
        : !result.found ? <section className="detail-card"><h2>Cadastro não encontrado</h2><p>Confira se abriu o link completo do e-mail. Se o problema continuar, fale com a CredCompras.</p></section> : <>
        {justSent && <p className="info-banner" role="status">Cadastro enviado. Guarde este link: ele mostra cada etapa da análise. Enviamos uma cópia por e-mail.</p>}
        <section className="detail-card">
          {status === "pending" && <><h2>Em análise</h2><p>A equipe está conferindo os dados e o documento. Você pode acompanhar a resposta por aqui e pelo e-mail do responsável.</p></>}
          {status === "needs_correction" && <><h2>Falta um ajuste</h2><p><strong>O que corrigir:</strong> {result.reason}</p><p>Enviamos para o e-mail do responsável um link com o formulário já preenchido. Abra o e-mail para corrigir e reenviar. Se não encontrar a mensagem, confira o spam ou fale com a CredCompras.</p></>}
          {status === "rejected" && <><h2>Cadastro não aprovado</h2>{result.reason && <p><strong>Motivo:</strong> {result.reason}</p>}<p>Se quiser tentar de novo, <Link className="underline" href="/cadastro-loja">faça um novo cadastro</Link> ou fale com a CredCompras.</p></>}
          {status === "approved" && <><h2>Cadastro aprovado</h2><p>O responsável recebeu por e-mail o convite para criar a senha e <Link className="underline" href="/entrar">entrar no painel da loja</Link>. Se não encontrar o convite, confira o spam ou fale com a CredCompras.</p><p>Quando o contrato desta unidade estiver disponível, o painel mostra os documentos e orienta o aceite com os códigos enviados por WhatsApp e e-mail.</p></>}
          {result.reviewed_at && status !== "pending" && <p className="form-microcopy">Atualizado em {formatDateTime(result.reviewed_at)}.</p>}
        </section>
        <section className="detail-card">
          <ol className="signup-track">{STEPS.map((step, index) => <li key={step.id} className={index < current ? "is-done" : index === current ? "is-current" : undefined} aria-current={index === current ? "step" : undefined}>
            <strong>{step.id === "decision" && status === "needs_correction" ? "Correção pedida" : step.id === "decision" && status === "rejected" ? "Cadastro não aprovado" : step.id === "decision" && status === "approved" ? "Cadastro aprovado" : step.label}</strong>
          </li>)}</ol>
        </section>
      </>}
    </div>
  </main>;
}
