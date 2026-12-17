# Integrações por unidade

A documentação da CredCompras fica em `/desenvolvedores`. O portal, o PDF, o [contrato OpenAPI 3.1](openapi.json) e a [coleção Postman 2.1](collection.postman.json) usam as mesmas operações e os mesmos exemplos. Atualize os esquemas das rotas e execute `node scripts/generate-store-api-docs.mjs` antes de registrar uma mudança. O teste `store-api-openapi.test.mjs` compara os arquivos versionados com as rotas e os esquemas.

Em produção, a base da API de parceiros é `https://api.credcompras.com/api/v1`; a especificação fica em `https://api.credcompras.com/api/v1/openapi.json`. O host também atende Supabase: `/auth/v1`, `/rest/v1`, `/storage/v1` e `/functions/v1` continuam encaminhados ao gateway. O acesso antigo `api.sejacredmais.com` permanece como alias para consumidores existentes.

## Uso das chaves e tratamento dos dados

- Cada unidade comunica quais escopos a integração precisa usar. O responsável cria a credencial em Minha loja › Integrações e pode revogá-la. Cada sistema guarda o segredo em um cofre e o transmite pelo cabeçalho `Authorization`. Troque ou revogue uma chave exposta.
- Consulte e envie dados da unidade conforme a finalidade autorizada. Na importação PF, o responsável confirma a base legal e deve conservar a evidência dessa decisão. Restrinja o acesso aos retornos que contêm contato. Retire o CPF dos caminhos de requisição armazenados em logs e nunca grave o cabeçalho de autorização.
- Respeite os limites comunicados para a chave, a origem e a unidade. Respostas `429` informam a espera por `Retry-After`. A administração pode suspender a chave para interromper abuso ou acesso indevido. O painel registra a revogação em auditoria.
- Mudanças incompatíveis usam uma nova versão de URL. O aviso de descontinuação será comunicado com pelo menos 90 dias de antecedência, com a data e o caminho de migração.

A API está ligada em produção desde 30/11/2026 (`STORE_API_ENVIRONMENT=live`, `private.store_api_runtime.environment='live'`) com o plano `padrao`: 60 chamadas/min por chave, 120/min por origem e 10.000/dia por unidade (`private.api_rate_plans`). A D19 pode trocar esses limites. O painel só emite chaves do ambiente que o servidor atende. Em homologação isolada, a chave de teste passou na leitura da própria unidade, no limite com `Retry-After` e na revogação. Uma chave de produção e a leitura de outra unidade foram recusadas. Em contêiner isolado, o release `8ee94171b51c` também aceitou a importação de um cliente e um produto, repetiu as respostas pela chave de idempotência e recusou o conteúdo alterado com 409. O banco registrou uma importação por recurso e a confirmação de base legal. O piloto com ERP e a liberação pública continuam vinculados às decisões de integração. [Rodada de escrita](../release/registro/release-8ee94171b51c.md) [Publicação da correção de ambiente](../release/registro/release-6824466962b5.md)

## Sincronização incremental

As listagens aceitam `alterados_desde` no lugar de `desde`: devolvem o que foi criado ou alterado desde a data, do mais antigo ao mais novo, com `has_more` e um `next_cursor` que sempre aponta para o último item. A integração guarda o último cursor e repete a chamada com a mesma data. Sem novidade, o mesmo cursor volta. O gatilho `zz_touch_updated_at` grava `updated_at` em vendas, parcelas, antecipações, cadastros e produtos. Alterações com menos de 60 segundos ficam para a chamada seguinte, para não pular transações que confirmam depois (migration `202611300528`).

## Webhooks de saída

O [contrato OpenAPI](openapi.json) descreve aprovação e recusa da solicitação, aceite do contrato, boleto emitido, parcela vencida, pagamento de parcela e confirmação do envio de antecipação. `parcela.vencida` sai uma vez por parcela, no dia seguinte ao vencimento, só para parcelas vencidas nos últimos 30 dias. Cada evento tem `id`, `type`, `unit_id`, `created_at` e referências em `data`. Use `id` para deduplicar com o registro de recebimento. O mesmo `id` acompanha as novas tentativas.

O responsável confirma o destino em Minha loja › Integrações com verificação em duas etapas. Guarde o segredo mostrado uma vez. O destino precisa aceitar HTTPS na porta 443 com certificado válido. A entrega envia `X-CredMaisPay-Signature` no formato `t=<Unix em segundos>,v1=<hexadecimal>`. Calcule `HMAC-SHA256(segredo como texto UTF-8, t + '.' + corpo original)`. Compare em tempo constante, confira a atualidade do carimbo e só então leia o JSON. O prazo do carimbo é independente da idade do evento. A assinatura é refeita a cada tentativa.

Responda com HTTP 2xx após gravar o evento ou confirmar que o mesmo ID já foi gravado. As novas tentativas esperam até 1 min, 5 min, 15 min, 1 h, 3 h, 6 h e 12 h entre envios, dentro de 24 h. Erros de destino inválido ou chave inválida pedem correção antes do reenvio. Substituir o destino gera novo segredo e mantém o histórico do anterior na mesma unidade. Entregas pendentes do destino antigo ficam desativadas. Uma entrega já em transmissão pode terminar.

Em homologação e produção, a rotina exige `STORE_WEBHOOKS_ENABLED=true`, o ambiente correspondente em `STORE_API_ENVIRONMENT` e `STORE_WEBHOOK_ENCRYPTION_KEY` com 32 bytes em hexadecimal. Guarde a chave de criptografia no servidor e no material de recuperação protegido. A chave é usada para abrir os segredos assinadores guardados no banco. Depois de trocar a chave, os destinos que usavam a anterior precisam ser cadastrados de novo. O script `deploy/cron.sh` chama `/api/cron/webhooks-lojas` quando habilitado.

Referências [OpenAPI 3.1](https://spec.openapis.org/oas/v3.1.0.html#openapi-object) e [criptografia autenticada no Node.js](https://nodejs.org/api/crypto.html).
