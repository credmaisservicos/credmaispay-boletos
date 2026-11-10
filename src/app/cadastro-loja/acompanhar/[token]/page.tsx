import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";
import { getPublicSupabaseConfig, serverFetch } from "@/lib/supabase/env";
import { formatDateTime } from "@/lib/ui/labels";

export const metadata: Metadata = { title: "Acompanhar cadastro · CredMaisPay", robots: { index: false, follow: false } };

type SignupStatus = { found: boolean; name?: string; status?: string; submitted_at?: string; reviewed_at?: string | null; reason?: string | null; revision?: boolean };

const STEPS = [
  { id: "sent", label: "Cadastro enviado" },
  { id: "review", label: "Em análise pela CredMaisPay" },
  { id: "decision", label: "Decisão" },
  { id: "access", label: "Criar senha e entrar no painel" },
];

/** Public status of a store signup, opened from the link sent by e-mail after submitting. Shows no submitted data. */
export default async function StoreSignupTrackingPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ enviado?: string }> }) {
  await connection();
  const { token } = await params;
  const justSent = (await searchParams).enviado === "1";
  const config = getPublicSupabaseConfig();
  let result: SignupStatus = { found: false };
  if (config && /^[A-Za-z0-9_-]{32}$/.test(token)) {
    try {
      const response = await serverFetch(`${config.url}/rest/v1/rpc/store_signup_public_status`, {
        method: "POST", cache: "no-store",
        headers: { apikey: config.publishableKey, Authorization: `Bearer ${config.publishableKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ p_token: token }),
      });
      if (response.ok) result = await response.json() as SignupStatus;
    } catch { /* shown as unavailable below */ }
  }
  const status = result.status ?? "pending";
  // Index of the current step in STEPS for each signup status.
  const current = status === "approved" ? 3 : status === "pending" ? 1 : 2;

  return <main className="signup-page">
    <header className="signup-top"><Link href="/crediario-digital"><Image src="/brand/credmaispay.png" alt="CredMaisPay" width={150} height={50} priority /></Link></header>
    <div className="page-content signup-content">
      <div className="page-heading"><div><p className="eyebrow">Crediário CredMaisPay</p><h1>Acompanhar cadastro</h1>
        {result.found && <p>{result.name ? `Loja ${result.name}` : "Sua loja"} · enviado {result.submitted_at ? formatDateTime(result.submitted_at) : ""}{result.revision ? " · correção enviada" : ""}</p>}</div></div>
      {!result.found ? <section className="detail-card"><h2>Cadastro não encontrado</h2><p>Confira se abriu o link completo do e-mail. Se o problema continuar, fale com a CredMaisPay.</p></section> : <>
        {justSent && <p className="info-banner" role="status">Cadastro enviado. Guarde este link: ele mostra cada etapa da análise. Enviamos uma cópia por e-mail.</p>}
        <section className="detail-card">
          <ol className="signup-track">{STEPS.map((step, index) => <li key={step.id} className={index < current ? "is-done" : index === current ? "is-current" : undefined} aria-current={index === current ? "step" : undefined}>
            <strong>{step.id === "decision" && status === "needs_correction" ? "Correção pedida" : step.id === "decision" && status === "rejected" ? "Cadastro não aprovado" : step.id === "decision" && status === "approved" ? "Cadastro aprovado" : step.label}</strong>
          </li>)}</ol>
        </section>
        <section className="detail-card">
          {status === "pending" && <><h2>Em análise</h2><p>A equipe confere os dados e o documento, normalmente em até 1 dia útil. Não precisa enviar de novo.</p></>}
          {status === "needs_correction" && <><h2>Falta um ajuste</h2><p><strong>O que corrigir:</strong> {result.reason}</p><p>Enviamos para o e-mail do responsável um link com o formulário já preenchido. Abra, corrija e envie de novo.</p></>}
          {status === "rejected" && <><h2>Cadastro não aprovado</h2>{result.reason && <p><strong>Motivo:</strong> {result.reason}</p>}<p>Se quiser tentar de novo, <Link className="underline" href="/cadastro-loja">faça um novo cadastro</Link> ou fale com a CredMaisPay.</p></>}
          {status === "approved" && <><h2>Cadastro aprovado</h2><p>O responsável recebeu por e-mail o convite para criar a senha. Depois é só <Link className="underline" href="/entrar">entrar no painel da loja</Link>.</p></>}
          {result.reviewed_at && status !== "pending" && <p className="form-microcopy">Atualizado em {formatDateTime(result.reviewed_at)}.</p>}
        </section>
      </>}
    </div>
  </main>;
}
