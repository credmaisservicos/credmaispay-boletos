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
