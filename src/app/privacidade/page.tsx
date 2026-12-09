import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { LegalPage, companyLine, contactLine, loadLegalInfo } from "@/components/legal-page";
import { indexPublicPage } from "@/lib/public-site";

export const metadata: Metadata = { ...indexPublicPage("/privacidade"), title: "Política de privacidade · CredMaisPay" };

export default async function PrivacyPage() {
  await connection();
  const info = await loadLegalInfo();
  return <LegalPage title="Política de privacidade" updated="26/11/2026" current="/privacidade">
    <p>Esta política explica como a operação CredMaisPay trata os dados no crediário. A identificação cadastrada é {companyLine(info)}. Para pedidos de privacidade, use {contactLine(info)}.</p>
    <nav className="inline-actions" aria-label="Nesta página"><a href="#dados">Dados que usamos</a><a href="#finalidade">Finalidades</a><a href="#biometria">Biometria</a><a href="#fornecedores">Fornecedores</a><a href="#retencao">Retenção</a><a href="#seus-direitos">Seus direitos</a></nav>
    <ol>
      <li id="dados"><strong>Dados que usamos.</strong> Tratamos dados de identificação, contatos, endereço, renda e documentos de clientes. Também registramos propostas, compras, pagamentos, sessões e aceites. No credenciamento, usamos os dados comerciais e bancários da unidade e os dados do titular ou representante. Para empresas, isso pode incluir o cartão CNPJ e a prova dos poderes de representação.</li>
      <li id="finalidade"><strong>Análise e execução do crédito.</strong> Usamos a ficha e os documentos para analisar o pedido, formalizar a venda, emitir cobranças e acompanhar pagamentos. A proteção do crédito abrange a consulta a bureaus quando a finalidade estiver registrada. Usamos registros de segurança para prevenir fraude e atender obrigações legais. A equipe analisa as propostas. A IA pode extrair informações e sugerir pontos para conferência. Uma regra de aprovação automática pode operar apenas quando habilitada pela administração para casos elegíveis. Uma pessoa decide as recusas.</li>
      <li id="biometria"><strong>Dados biométricos.</strong> Quando a verificação estiver habilitada, usamos RG ou CNH e selfie para conferir a identidade e prevenir fraude no cadastro ou na assinatura. A conferência facial é uma etapa de identificação. O uso da biometria segue as hipóteses do art. 11 da LGPD, incluindo a prevenção à fraude e a segurança do titular nos processos de identificação, conforme a finalidade apresentada.</li>
      <li id="fornecedores"><strong>Fornecedores e compartilhamento.</strong> A loja acessa as solicitações e vendas de sua unidade autorizada. Conforme a operação e os serviços habilitados, podem receber os dados necessários o Asaas para pagamentos, a Anthropic ou a OpenAI para extração e apoio à análise, o Resend para e-mail, a Evolution e o WhatsApp para mensagens, a Cloudflare para segurança e provedores de consulta de crédito. O resultado da consulta de bureau fica com a equipe autorizada. Obrigações legais podem exigir o fornecimento a autoridades.</li>
      <li><strong>Transferência internacional.</strong> Serviços de infraestrutura, comunicação ou análise podem envolver processamento fora do Brasil. Quando houver transferência, o tratamento deve usar um mecanismo previsto na LGPD e observar as regras da ANPD. Você pode pedir informações sobre os destinatários e as salvaguardas pelo canal de privacidade.</li>
      <li><strong>Cookies e armazenamento.</strong> A plataforma usa cookies e armazenamento do navegador para sessão, proteção de acesso, unidade ativa e preferências da interface. Controles de segurança na borda podem verificar acessos suspeitos.</li>
      <li><strong>Medição de uso.</strong> Quando habilitada na unidade do piloto, a plataforma registra etapas de importação, solicitação, análise, venda e aceite para melhorar o serviço. Os eventos incluem unidade, papel, horário e informações da etapa, como formato do lote ou tempo de análise. Ficam fora dos eventos documentos, nomes, contatos, valores individuais e conteúdo dos arquivos. A retenção cobre o mês corrente e os 12 meses anteriores.</li>
      <li id="retencao"><strong>Retenção e segurança.</strong> Guardamos os registros conforme a finalidade e o prazo aplicável à operação. O padrão do sistema após quitação ou encerramento é de cinco anos, sujeito à política de retenção e às obrigações aplicáveis. As imagens usadas na conferência facial ficam em armazenamento privado, vinculadas à proposta ou ao contrato, e não são apagadas automaticamente após a decisão; o acesso é restrito, temporário e auditado. Pedidos de exclusão são avaliados conforme a necessidade legal de preservar a evidência.</li>
      <li id="seus-direitos"><strong>Seus direitos.</strong> Pelo canal de privacidade, você pode solicitar confirmação e acesso, corrigir dados, conhecer os compartilhamentos e pedir a revisão de uma decisão automatizada quando aplicável. Consulte <Link className="table-link" href="/excluir-conta">como excluir sua conta</Link> para pedir a exclusão de dados sem necessidade de retenção. Você também pode pedir pelo mesmo canal o contato do encarregado.</li>
    </ol>
    <p>Consulte a <a className="table-link" href="https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm">Lei Geral de Proteção de Dados</a> e as orientações de <a className="table-link" href="https://www.gov.br/anpd/pt-br/assuntos/assuntos-internacionais/transferencia-internacional-de-dados">transferência internacional da ANPD</a>.</p>
  </LegalPage>;
}
