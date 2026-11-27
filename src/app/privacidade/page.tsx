import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { LegalPage, companyLine, contactLine, loadLegalInfo } from "@/components/legal-page";
import { indexPublicPage } from "@/lib/public-site";

export const metadata: Metadata = { ...indexPublicPage("/privacidade"), title: "Política de privacidade · CredMaisPay" };

export default async function PrivacyPage() {
  await connection();
  const info = await loadLegalInfo();
  return <LegalPage title="Política de privacidade" updated="05/11/2026" current="/privacidade">
    <p>Controladora: {companyLine(info)}. Contato para privacidade e direitos do titular: {contactLine(info)}.</p>
    <nav className="inline-actions" aria-label="Nesta página"><a href="#dados">Dados que usamos</a><a href="#finalidade">Para quê</a><a href="#retencao">Por quanto tempo</a><a href="#seus-direitos">Seus direitos</a></nav>
    <ol>
      <li id="dados"><strong>Dados que usamos.</strong> Para clientes: nome, CPF, nascimento, contatos, endereço, renda, documentos (identidade, endereço, extratos, holerite), compras, pagamentos e registros de acesso e aceite. Para cadastrar uma loja: dados comerciais e de endereço, contatos da loja, nome, CPF, telefone e e-mail do dono ou representante legal e, para pessoa jurídica, o cartão CNPJ.</li>
      <li id="finalidade"><strong>Para quê.</strong> Analisar a proposta de crédito, com apoio de sistemas automatizados, inclusive inteligência artificial que confere os documentos e os dados da ficha (casos simples podem ser aprovados automaticamente; recusas são sempre decididas por uma pessoa), formalizar a venda, emitir boletos e Pix, enviar lembretes, cobrar, prevenir fraudes e cumprir a lei. Bases legais: execução de contrato, proteção do crédito, legítimo interesse e obrigação legal (LGPD, art. 7º).</li>
      <li><strong>Com quem.</strong> A loja da compra (só os clientes dela), fornecedores de inteligência artificial contratados para conferir documentos e apoiar a análise (sem uso dos dados para treinar modelos), banco e meios de pagamento, provedores de e-mail e WhatsApp, cadastros de crédito em caso de atraso (com aviso prévio) e autoridades quando a lei exigir. Não vendemos dados.</li>
      <li id="retencao"><strong>Por quanto tempo.</strong> Dados de clientes: até 5 anos após a quitação ou o encerramento, ressalvadas obrigações legais. Dados do cadastro de lojas: durante a análise e a relação com a CredMaisPay, e pelo período necessário para cumprir obrigações legais. O cartão CNPJ fica em armazenamento privado: é excluído após a recusa e, se a loja for aprovada, mantido enquanto ela estiver ativa e excluído após a desativação. O acesso é restrito a administradores e auditado.</li>
      <li><strong>Segurança.</strong> Documentos em arquivo privado com acesso registrado, separação por loja, verificação em duas etapas e cópias diárias.</li>
      <li id="seus-direitos"><strong>Seus direitos.</strong> Acessar, corrigir, pedir a exclusão do que não for necessário (veja <Link className="table-link" href="/excluir-conta">como excluir sua conta</Link>), saber com quem compartilhamos e pedir a revisão da decisão. Respondemos em até 15 dias.</li>
    </ol>
  </LegalPage>;
}
