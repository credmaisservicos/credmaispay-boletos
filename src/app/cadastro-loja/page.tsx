import type { Metadata } from "next";
import { CredComprasIdentity } from "@/components/credcompras-identity";
import Link from "next/link";
import { StoreRegistrationForm } from "@/components/store-registration-form";

export const metadata: Metadata = { title: "Cadastre sua loja · CredCompras" };

/** Public "Cadastre sua loja" (site button): the store fills its registration; an operator admin approves or rejects. */
export default async function StoreSignupOpenPage({ searchParams }: { searchParams: Promise<{ enviado?: string }> }) {
  const sent = (await searchParams).enviado === "1";
  return <main className="signup-page">
    <header className="signup-top"><Link href="/crediario-digital"><CredComprasIdentity size="md" /></Link></header>
    <div className="page-content signup-content">
      <div className="page-heading"><div><h1>Cadastre sua loja</h1>
        <p>A CredCompras confere o cadastro e envia o acesso ao responsável quando a loja for aprovada.</p></div></div>
      {sent
        ? <section className="detail-card" role="status"><h2>Cadastro enviado</h2><p>Confira o e-mail do responsável para acompanhar a análise. Quando a loja for aprovada, ele recebe um convite para criar a senha.</p><p><Link className="table-link action-control" href="/crediario-digital">Voltar ao site</Link></p></section>
        : <><section className="detail-card" aria-labelledby="signup-docs"><h2 id="signup-docs">Antes de começar</h2><ul><li>Dados e endereço da loja.</li><li>CPF, celular e e-mail do responsável.</li><li>Cartão CNPJ para pessoa jurídica.</li></ul></section><StoreRegistrationForm mode="public" /></>}
    </div>
  </main>;
}
