# CET e pendências externas (13/11/2026)

## Correção do CET

A revisão encontrou um teto fixo de 1.000 na taxa anual da migration 184. Um financiamento com pagamento único de 115% do principal após sete dias tem CET de 146.103,85% ao ano, mas retornava 100.000,00%.

A migration 185 resolve a taxa em escala logarítmica, com intervalo calculado a partir dos fluxos e do primeiro vencimento. Isso remove o teto sem aumentar o número de iterações conforme a magnitude da taxa. A apresentação da taxa também deixa de usar a máscara de sete dígitos que produzia `#` em valores grandes.

Não há atualização dos textos de contratos nesta migration. Contratos já aceitos permanecem imutáveis; documentos novos ou regenerados usam o cálculo corrigido.

Regressão: `tests/db/cet-rate.sql`, em banco vazio e isolado do CI, com dados fictícios. Inclui os prazos de um, sete e 365 dias, comparação com a solução analítica, renderização do CET no termo, financiamento sem acréscimo, venda inexistente e formatação de taxas grandes. O primeiro teste falhou no CI pela causa esperada: `expected 1461.0385314686344413, got 1000.0000000000000000` (run `43362764700`).

## Pix Automático

A consulta autenticada `GET /pix/automatic/authorizations?limit=1` retornou HTTP 403 com a mensagem: “Você não possui permissão para utilizar este recurso. Entre em contato com seu gerente de contas.”

O webhook de produção permanece habilitado, sem interrupção, com os dez eventos de cobrança/transferência existentes e nenhum evento de Pix Automático. Não foi feita nova cobrança, autorização, transferência ou envio de mensagem. A liberação do recurso depende do Asaas; uma vez liberado, será preciso inscrever os cinco eventos de autorização usados pela aplicação e validar sua entrega.

## Backup externo

Não existe `BACKUP_OFFSITE_DEST` configurado nem credencial de armazenamento externo no ambiente da aplicação. O backup local continua disponível e informava restauração verificada. Isso não protege contra perda do servidor inteiro.

O usuário não dispõe de um destino escolhido. Opção proposta: bucket privado Cloudflare R2 Standard, com acesso restrito ao backup e retenção de 14 dias. No volume observado de aproximadamente 135 MB por snapshot, seriam cerca de 1,9 GB, sem considerar crescimento. A faixa gratuita publicada inclui 10 GB-mês de armazenamento, compartilhada com os outros usos da conta; não é garantia de custo zero. A assinatura e o acesso à conta precisam estar disponíveis antes da configuração. Não foi criado ou contratado serviço.

Referências oficiais: [preços R2](https://developers.cloudflare.com/r2/pricing/), [acesso inicial ao R2](https://developers.cloudflare.com/r2/get-started/), [Pix Automático no Asaas](https://docs.asaas.com/docs/pix-automatico-implementacao).

## Validação e publicação

- Publicado o commit `f70d4506b67e8408109017950de7418a19a76c31`, CI `43363856975`: 25 arquivos SQL, lint, tipos, 434 testes Node e build aprovados.
- Imagem do artefato do mesmo commit; SHA-256 do arquivo: `446097263f7f7b78f99ed00f037ca304366b55e656b56285d6ca8e86733ac9a6`. A aplicação não mudou neste ajuste de banco, por isso o conteúdo da imagem permanece igual ao anterior.
- Backup prévio `before-cet185-*.sql.gz` em `/root/crediario-backups/`, validado com gzip e marcador de conclusão do `pg_dumpall`. Funções anteriores preservadas em `cet185-functions-before-*.sql` no mesmo diretório. Tag de imagem para rollback: `crediario-boletos:rollback-cet185-f70d450`.
- A primeira tentativa da migration foi recusada integralmente porque `cet_annual_rate` pertence a `supabase_admin`, enquanto `rate_text` pertence a `postgres`. A transação foi revertida; a aplicação permaneceu na versão anterior. A aplicação posterior com `supabase_admin` concluiu em transação única com `ON_ERROR_STOP`.
- Hash e quantidade dos contratos aceitos idênticos antes e depois da migration. Nenhum texto aceito foi regravado.
- Smoke pós-deploy: 38/38; aplicação saudável, sem reinícios. Consulta somente leitura: formatação `146103,85%`, taxas grandes sem `#` e resíduo do valor presente de `0,00000000` centavos nas duas vendas elegíveis existentes.
- Backup externo: o usuário confirmou acesso ao Cloudflare, mas escolheu fazer o login depois. Aba de login aberta no navegador do Orca; nenhum armazenamento ou assinatura criado.
- A revisão automática de aprovação bloqueou a tentativa de alterar a inscrição de eventos do webhook em produção, exigindo autorização específica. A ação não foi executada; as consultas seguintes confirmaram o 403 do Pix Automático e a configuração anterior preservada.
