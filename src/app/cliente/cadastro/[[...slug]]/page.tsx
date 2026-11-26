import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ErrorNote } from "@/components/ui";
import { readPublicRpc } from "@/lib/supabase/public-rpc-view";
import { AuthCard } from "@/app/entrar/auth-card";
import { RegistrationForm } from "./registration-form";
import "../../login.css";

export const metadata = { title: "Cadastro de clientes · CredMaisPay", robots: { index: false, follow: false } };

export default async function CustomerRegistrationPage({ params }: { params: Promise<{ slug?: string[] }> }) {
  await connection();
  const { slug: [slug, extra] = [] } = await params;
  if (extra || (slug && !/^[a-z0-9-]{2,80}$/.test(slug))) notFound();
  const store = slug ? await readPublicRpc<{ name: string }>("public_store_page", { p_slug: slug }) : null;
  if (store?.status === "ok" && !store.data) notFound();
  const title = slug ? "Cadastro de clientes" : "Entrar com e-mail";
  const description = store?.status === "ok" && store.data
    ? `Cadastre-se na ${store.data.name} para acessar o app CredMaisPay antes da primeira compra.`
    : "Use o e-mail que você confirmou no cadastro enviado pela loja.";
  return <AuthCard title={title} description={store?.status === "unavailable" ? undefined : description} customer>
    {store?.status === "unavailable" ? <ErrorNote retry>Não foi possível carregar o cadastro da loja.</ErrorNote> : <RegistrationForm slug={slug} />}
    <Link href={slug ? "/cliente/cadastro" : "/cliente"} className="capp-link-button action-control">{slug ? "Já tenho cadastro por e-mail" : "Entrar com CPF"}</Link>
  </AuthCard>;
}
