import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { StoreRegistrationForm } from "@/components/store-registration-form";

export const metadata: Metadata = { title: "Cadastre sua loja · CredMaisPay" };

/** Public "Cadastre sua loja" (site button): the store fills its registration; an operator admin approves or rejects. */
export default async function StoreSignupOpenPage({ searchParams }: { searchParams: Promise<{ enviado?: string }> }) {
  const sent = (await searchParams).enviado === "1";
  return <main className="signup-page">
    <header className="signup-top"><Link href="/crediario-digital"><Image src="/brand/credmaispay.png" alt="CredMaisPay" width={150} height={50} priority /></Link></header>
    <div className="page-content signup-content">
      <div className="page-heading"><div><p className="eyebrow">Crediário CredMaisPay</p><h1>Cadastre sua loja</h1>
        <p>Venda parcelado em até 24x sem usar o cartão do cliente. Preencha os dados da loja e do dono ou representante legal. Para empresas, anexe o cartão CNPJ; a CredMaisPay confere tudo antes de liberar o acesso ao painel.</p></div></div>
      {sent
        ? <section className="detail-card"><h2>Cadastro enviado</h2><p>Recebemos os dados da sua loja. Assim que a CredMaisPay aprovar, o responsável recebe um e-mail para criar a senha e entrar no painel.</p><p><Link className="table-link action-control" href="/crediario-digital">Voltar ao site</Link></p></section>
        : <StoreRegistrationForm mode="public" />}
    </div>
  </main>;
}
