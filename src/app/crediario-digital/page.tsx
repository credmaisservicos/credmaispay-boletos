import type { Metadata } from "next";
import { CredComprasIdentity } from "@/components/credcompras-identity";
import Link from "next/link";
import { connection } from "next/server";
import { ArrowUpRight, CircleDot, Glasses, Wrench } from "lucide-react";
import { companyLine, contactLine, loadLegalInfo } from "@/components/legal-page";
import { indexPublicPage } from "@/lib/public-site";
import styles from "./site.module.css";

export const metadata: Metadata = {
  ...indexPublicPage("/crediario-digital"),
  title: "Crediário para lojas | CredCompras",
  description: "Crediário com análise de crédito, pagamento parcelado e antecipação para lojas parceiras.",
};

const segments = [
  { label: "Óticas", detail: "Armações, lentes e outros produtos da loja.", Icon: Glasses },
  { label: "Oficinas", detail: "Peças e serviços para clientes da oficina.", Icon: Wrench },
  { label: "Lojas de pneus", detail: "Vendas para empresas com contratação no CNPJ da compradora.", Icon: CircleDot },
];

export default async function CrediarioDigitalPage() {
  await connection();
  const company = await loadLegalInfo();
  return <div className={styles.site}>
    <header className={styles.top}>
      <Link href="/crediario-digital" aria-label="CredCompras, página inicial">
        <CredComprasIdentity size="md" />
      </Link>
      <nav aria-label="Navegação principal">
        <a href="#como-funciona">Como funciona</a>
        <Link href="/entrar">Painel da loja <ArrowUpRight size={16} aria-hidden="true" /></Link>
      </nav>
    </header>
    <main className={styles.main}>
      <section className={styles.hero} aria-labelledby="crediario-titulo">
        <div className={styles.intro} id="crediario-titulo">
          <p className={styles.eyebrow}>Crediário para lojas</p>
          <h1>Venda a prazo com antecipação</h1>
          <p>Ofereça pagamento parcelado no balcão. A CredCompras analisa o crédito, cobra as parcelas e antecipa à loja o valor da venda, descontada a comissão.</p>
          <div className={styles.actions}>
            <Link className={styles.primary} href="/cadastro-loja">Cadastrar minha ótica <ArrowUpRight size={19} aria-hidden="true" /></Link>
            <Link className={styles.secondary} href="/cliente">Ver minhas parcelas</Link>
          </div>
        </div>
        <section className={styles.steps} id="como-funciona" aria-labelledby="etapas-titulo">
          <h2 id="etapas-titulo">Da solicitação à antecipação</h2>
          <ol>
            <li><strong>Envie a solicitação</strong><p>A loja cadastra a venda e envia os documentos para análise.</p></li>
            <li><strong>Cliente confere e assina</strong><p>Após a aprovação, o cliente aceita o contrato e paga a entrada, quando exigida.</p></li>
            <li><strong>A loja acompanha o recebimento</strong><p>O financeiro autoriza a antecipação. A situação fica disponível no painel.</p></li>
          </ol>
        </section>
      </section>
      <section className={styles.segments} aria-labelledby="segmentos-titulo">
        <div>
          <h2 id="segmentos-titulo">Para quais lojas?</h2>
          <p>Óticas podem iniciar o cadastro online. Oficinas e lojas de pneus entram por convite da CredCompras.</p>
        </div>
        <ul>{segments.map(({ label, detail, Icon }) => <li key={label}>
          <Icon size={24} strokeWidth={1.7} aria-hidden="true" />
          <strong>{label}</strong><p>{detail}</p>
        </li>)}</ul>
      </section>
    </main>
    <footer className={styles.footer}>
      <div className={styles.footerDetails}>
        <strong>{companyLine(company)}</strong>
        {company.address && <address>{company.address}</address>}
        {company.phone || company.email ? <p>Atendimento · {contactLine(company)}</p> : <p>Atendimento pelo app do cliente ou pelo painel da loja.</p>}
        <p>Confira o Custo Efetivo Total (CET) e as condições da compra antes de assinar.</p>
      </div>
      <nav aria-label="Atalhos e informações legais">
        <Link href="/cliente">App do cliente</Link>
        <Link href="/termos">Termos de uso</Link>
        <Link href="/privacidade">Privacidade</Link>
      </nav>
    </footer>
  </div>;
}
