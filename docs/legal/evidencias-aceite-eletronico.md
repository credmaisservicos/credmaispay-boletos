# Evidências do aceite eletrônico de contratos

## O que o aplicativo registra

Nos aceites novos do portal por link, do app do cliente e do balcão da loja, o servidor monta o PDF com o texto imutável da venda, a versão do modelo, o nome digitado e o horário de aceite. Calcula SHA-256 dos bytes, grava o PDF original em um bucket privado e registra o caminho e o digest na mesma transação que marca o contrato como aceito. A RPC confere que o objeto existe e que o metadado criado pelo servidor contém o mesmo digest.

O registro associa o digest ao contrato e inclui nome, horário, IP, navegador, canal de aceite, SHA-256 do texto e evento de auditoria. O balcão também exige uma verificação recente do cliente. O app nunca grava o código OTP em claro.

O painel do operador e da loja mostra o hash do texto e, nos aceites novos, o hash do PDF aceito. Os endpoints autorizados baixam os bytes originais do bucket privado, recalculam o SHA-256 e interrompem a entrega se não corresponder ao digest persistido. A resposta informa o hash no cabeçalho `X-Contract-PDF-SHA256`.

## Calcular e conferir o SHA-256

Node.js tem o cálculo embutido, sem serviço externo:

```ts
import { createHash } from "node:crypto";

const pdfSha256 = createHash("sha256")
  .update(pdfBytes)
  .digest("hex");
```

Para conferir um PDF baixado, calcule novamente o digest dos bytes e compare com `sale_contracts.accepted_pdf_sha256` ou com o cabeçalho `X-Contract-PDF-SHA256`. No PowerShell, também é possível usar `Get-FileHash -Algorithm SHA256 .\contrato.pdf`. Qualquer mudança nos bytes produz outro digest.

O PDF imprime o hash do texto do contrato. O hash do PDF final fica no banco, no painel e no cabeçalho HTTP: imprimir o hash final dentro do próprio PDF alteraria os bytes e, portanto, mudaria o hash que se tenta imprimir.

## Limites da evidência

- SHA-256 confirma que os bytes conferem com o digest registrado; sozinho não identifica quem aceitou nem prova que houve consentimento.
- O caminho do arquivo e o digest ficam na tabela `sale_contracts`; o PDF fica no bucket privado `sale-contracts`. Downloads passam pelas rotas que primeiro verificam a autorização do cliente, da loja ou do operador.
- No link, a autoria é associada ao token de acesso e à confirmação explícita. No app, é associada à sessão autenticada do cliente. No balcão, à confirmação de verificação recente e ao registro da loja.
- O campo de canal identifica link, sessão ou balcão. Ele não registra se a sessão do cliente foi aberta por código enviado a WhatsApp/e-mail ou por link de acesso. O código de uso único não é preservado como prova; guardar OTP em claro seria inseguro.
- KYC biométrico/documental é um processo separado. Nome digitado e hash do contrato não equivalem à validação biométrica ou à prova de identidade.
- A antecipação da loja, no modelo atual, é criada após o aceite do contrato do cliente e aguarda autorização financeira. Não há um aceite eletrônico separado da loja para cada antecipação; este documento não afirma que exista.
- Este mecanismo não homologa Asaas, boletos, Pix, baixa ou repasses. Essas transações exigem validação própria de credenciais, webhooks e conciliação.
- A migration `202611160208_contract_pdf_sha256.sql` preserva contratos já aceitos; ela não inventa arquivo nem hash histórico retroativo. Contratos aceitos antes da migration não têm o PDF original retido por este mecanismo.

## Observação jurídica

A MP nº 2.200-2 admite outros meios de comprovação de autoria e integridade quando acordados pelas partes ou aceitos por quem recebe o documento. A Lei nº 14.063 classifica assinaturas em níveis distintos. O CPC, art. 784, § 4º, prevê a dispensa de testemunhas em título eletrônico quando a integridade for conferida por provedor de assinatura. Um SHA-256 calculado pelo próprio aplicativo, por si só, não torna o contrato automaticamente executável nem garante resultado judicial. A suficiência da prova, a redação do consentimento, a retenção e o fluxo de antecipação precisam de revisão jurídica antes de uso como garantia legal.

Referências oficiais: [MP nº 2.200-2, art. 10, § 2º](https://sidof2.planalto.gov.br/sidof/ajuda/informacoes/legislacao-03-icpbrasil.html), [Lei nº 14.063/2020](https://www.planalto.gov.br/ccivil_03/_ato2019-2022/2020/lei/l14063.htm) e [CPC, art. 784, § 4º](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2015/lei/l13105.htm).

## Estado da implementação

O código e os testes locais deste fluxo não significam homologação de produção. Esta alteração ainda precisa da migration e da imagem correspondente implantadas; depois, o aceite e o download devem ser conferidos em ambiente de homologação antes de declarar o fluxo operacional. O sistema não usa carimbo de tempo externo confiável nem certificado ICP-Brasil neste fluxo.

### Verificação local desta alteração — 17/11/2026

| Verificação | Resultado |
|---|---|
| Suíte Node completa (execução sequencial por arquivo) | 86 arquivos passaram; rotas e Storage usam mocks. |
| TypeScript e ESLint | Passaram com Next.js 16.4.6. |
| Build de produção | Passou com Next.js 16.4.6; 239 páginas estáticas foram geradas. |
| Sintaxe dos scripts E2E alterados | Passou; os fluxos não foram executados em navegador. |
| Teste SQL da migration | Não executado: não há PostgreSQL/`psql` local disponível. A migration não foi aplicada. |
| Aceite real, KYC e transação financeira | Não realizados; portanto, não homologados por esta alteração. |
