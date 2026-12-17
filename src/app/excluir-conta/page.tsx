import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { LegalPage, companyLine, contactLine, loadLegalInfo } from "@/components/legal-page";

export const metadata: Metadata = { title: "Excluir conta · CredCompras" };

/** Public account deletion page of the customer and store apps (the web link Google Play asks for). */
export default async function DeleteAccountPage() {
  await connection();
  const info = await loadLegalInfo();
  return <LegalPage title="Excluir sua conta dos apps CredCompras" updated="04/11/2026" current="/excluir-conta">
    <p>Esta página explica como pedir a exclusão da sua conta dos apps <strong>Cliente CredCompras</strong> e <strong>Crediário CredCompras</strong> e dos seus dados. Responsável: {companyLine(info)}.</p>
    <nav className="inline-actions" aria-label="Escolha seu perfil"><a href="#cliente">Sou cliente</a><a href="#loja">Faço parte de uma loja</a></nav>
    <h2 id="cliente">App Cliente CredCompras (clientes)</h2>
    <ol>
      <li><strong>Pelo app.</strong> Entre no app, abra <strong>Conta → Segurança e privacidade</strong>, vá em <strong>Seus direitos (LGPD)</strong> e escolha <strong>Exclusão dos meus dados</strong>.</li>
      <li><strong>Sem o app.</strong> Envie o pedido para {contactLine(info)}, com seu nome completo e CPF, escrevendo &quot;Excluir minha conta&quot;. Para sua segurança, podemos confirmar sua identidade antes de excluir.</li>
      <li><strong>Prazo.</strong> Respondemos em até 15 dias.</li>
      <li><strong>O que é apagado.</strong> O acesso ao app, a biometria cadastrada, os contatos, os documentos enviados e os dados de cadastro que não sejam mais necessários.</li>
      <li><strong>O que fica guardado e por quanto tempo.</strong> Enquanto houver parcelas em aberto, os dados da compra continuam guardados para a cobrança. Contratos, pagamentos e registros de aceite ficam pelo prazo exigido por lei. Depois disso, os seus dados pessoais são anonimizados.</li>
    </ol>
    <h2 id="loja">App Crediário CredCompras (lojas)</h2>
    <ol>
      <li><strong>Funcionário da loja.</strong> Peça ao responsável da loja para desativar seu acesso em <strong>Equipe</strong>, ou envie o pedido para {contactLine(info)} com seu nome, e-mail de acesso e o nome da loja, escrevendo &quot;Excluir minha conta&quot;.</li>
      <li><strong>Responsável da loja.</strong> Envie o pedido para {contactLine(info)} com seu nome, e-mail de acesso e CNPJ da loja. Podemos confirmar sua identidade antes de excluir.</li>
      <li><strong>Prazo.</strong> Respondemos em até 15 dias.</li>
      <li><strong>O que é apagado.</strong> O acesso ao app, o segundo fator de login e os dados pessoais do usuário que não sejam mais necessários.</li>
      <li><strong>O que fica guardado e por quanto tempo.</strong> Vendas, propostas, contratos, repasses e registros de auditoria da loja ficam pelo prazo exigido por lei, porque comprovam operações com clientes. Depois disso, os dados pessoais são anonimizados.</li>
    </ol>
    <p>Mais detalhes na <Link className="table-link" href="/privacidade">Política de privacidade</Link>.</p>
  </LegalPage>;
}
