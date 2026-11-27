# Integrações por unidade

A documentação da CredMaisPay fica em `/desenvolvedores`. O portal, o PDF, o [contrato OpenAPI 3.1](openapi.json) e a [coleção Postman 2.1](collection.postman.json) usam as mesmas operações e os mesmos exemplos. Atualize os esquemas das rotas e execute `node scripts/generate-store-api-docs.mjs` antes de registrar uma mudança. O teste `store-api-openapi.test.mjs` compara os arquivos versionados com as rotas e os esquemas.

## Uso das chaves e tratamento dos dados

- Cada unidade comunica quais escopos a integração precisa usar. O responsável cria a credencial em Minha loja › Integrações e pode revogá-la. Cada sistema guarda o segredo em um cofre e o transmite pelo cabeçalho `Authorization`. Troque ou revogue uma chave exposta.
- Consulte e envie dados da unidade conforme a finalidade autorizada. Na importação PF, o responsável confirma a base legal e deve conservar a evidência dessa decisão. Restrinja o acesso aos retornos que contêm contato. Retire o CPF dos caminhos de requisição armazenados em logs e nunca grave o cabeçalho de autorização.
- Respeite os limites comunicados para a chave, a origem e a unidade. Respostas `429` informam a espera por `Retry-After`. A administração pode suspender a chave para interromper abuso ou acesso indevido. O painel registra a revogação em auditoria.
- Mudanças incompatíveis usam uma nova versão de URL. O aviso de descontinuação será comunicado com pelo menos 90 dias de antecedência, com a data e o caminho de migração.

O texto acima prepara os termos de uso para a habilitação. A D19 define limites e condições comerciais. A homologação precisa confirmar as rotas, o isolamento da base de teste, a remoção de CPF dos logs de acesso e a autenticação por chave nesse ambiente.
