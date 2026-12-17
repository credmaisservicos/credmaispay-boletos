import type { Metadata } from "next";
import { connection } from "next/server";
import { LegalPage, companyLine, contactLine, loadLegalInfo } from "@/components/legal-page";
import { indexPublicPage } from "@/lib/public-site";

export const metadata: Metadata = { ...indexPublicPage("/termos"), title: "Termos de uso · CredCompras" };

export default async function TermsPage() {
  await connection();
  const info = await loadLegalInfo();
  return <LegalPage title="Termos de uso" updated="01/11/2026" current="/termos">
    <p>A plataforma CredCompras Boletos é operada por {companyLine(info)}.</p>
    <nav className="inline-actions" aria-label="Nesta página"><a href="#uso">Uso</a><a href="#seguranca">Segurança</a><a href="#registros">Registros</a><a href="#contato">Contato</a></nav>
    <ol>
      <li id="uso"><strong>Uso.</strong> Lojas parceiras e a equipe CredCompras usam com conta pessoal; clientes acompanham a compra pelo link pessoal.</li>
      <li id="seguranca"><strong>Segurança.</strong> Não compartilhe senha, código de verificação ou o link do cliente. Avise a CredCompras se suspeitar de acesso indevido.</li>
      <li><strong>Proibido.</strong> Documentos falsos, vendas que não existem, tentar ver dados de outra loja ou cliente, copiar dados em massa e cobrança abusiva.</li>
      <li id="registros"><strong>Registros.</strong> O sistema registra as ações importantes (propostas, decisões, documentos abertos, pagamentos e aceites) para segurança e prova.</li>
      <li><strong>Avisos.</strong> O sistema envia mensagens por e-mail, WhatsApp e notificações.</li>
      <li><strong>Disponibilidade.</strong> Pode haver pausas para manutenção, avisadas no topo dos painéis sempre que possível.</li>
      <li><strong>Suspensão.</strong> Contas podem ser suspensas por fraude, uso indevido ou ordem judicial.</li>
      <li><strong>Privacidade.</strong> Segue a Política de Privacidade.</li>
      <li id="contato"><strong>Contato.</strong> {contactLine(info)}.</li>
    </ol>
  </LegalPage>;
}
