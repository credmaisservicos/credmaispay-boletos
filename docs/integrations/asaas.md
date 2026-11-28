# Asaas — único provedor financeiro

O aplicativo usa somente o Asaas para novas cobranças e repasses. O adaptador, as variáveis e o endpoint de webhook do banco anterior foram retirados do código executável. Migrations e registros históricos são preservados; isso não mantém chamadas ao provedor anterior.

## O que está preparado

- Boletos de parcelas, acordos e mensalidades: emissão pelo operador financeiro, PDF e linha digitável.
- Pix de parcelas, acordos, entrada, quitação, lote de parcelas, mensalidades e recarga de consultas.
- Baixa automática de recebimentos confirmados na API, sem usar valores enviados pelo navegador ou apenas pelo corpo do webhook.
- Repasses individuais e agrupados pelo Asaas, via chave Pix da loja ou WalletId de conta Asaas vinculada.
- Reservas persistidas para impedir emissões concorrentes e repetição cega de operações após timeout.
- Eventos persistidos com idempotência; valores, cliente, referência, destino e ambiente conferidos antes dos efeitos financeiros.
- Tarifas de recebimento registradas separadamente em `asaas_receipts`. Tarifas informadas nas transferências ficam nos metadados da operação. São custo da CredMaisPay e não reduzem a baixa do cliente nem o repasse contratado da loja.

## Configuração no servidor

Arquivo: `/opt/crediario-boletos/app.env` na VPS do projeto `crediario`.

| Variável | Uso |
| --- | --- |
| `ASAAS_ENABLED` | `false` durante preparação; `true` somente após homologar conta, cobranças, webhook e destinos de repasse. |
| `ASAAS_PIX_AUTOMATIC_ENABLED` | Habilita a oferta de novas autorizações na interface depois de confirmar a disponibilidade no Asaas e homologar o fluxo. |
| `ASAAS_ENV` | `production` ou `sandbox`. Hosts oficiais são fixos no código; não há URL arbitrária. |
| `ASAAS_API_KEY` | Chave privada da conta correta e do ambiente escolhido. Somente no servidor. |
| `ASAAS_WEBHOOK_TOKEN` | Token independente da chave de API, de 32 a 255 caracteres, sem espaços. O mesmo token deve ser cadastrado no webhook do Asaas. |

Não enviar chaves ou tokens pelo chat. Não colocar em NEXT_PUBLIC_*, arquivos versionados, URLs, capturas de tela ou logs. A falta de chave, token válido ou ativação deixa os fluxos financeiros indisponíveis, sem simular sucesso.

A API Key deve ter as permissões necessárias aos serviços utilizados. A conta precisa estar aprovada e habilitada para os serviços. Se o Asaas exigir autorização de ação crítica para uma transferência, a operação permanece pendente até sua liberação; criar uma transferência não equivale a concluí-la.

## Webhook

URL de produção: `https://crediario.sejacredmais.com/api/webhooks/asaas`.

Autenticação: token próprio no header `asaas-access-token`. Não usar a API Key como token do webhook. A configuração de rede deve permitir o webhook pelo Cloudflare sem remover a proteção geral dos hosts.

Eventos para cadastrar:

- `PAYMENT_CREATED`, `PAYMENT_UPDATED`, `PAYMENT_OVERDUE`.
- `PAYMENT_CONFIRMED`, `PAYMENT_RECEIVED`.
- `PAYMENT_REFUNDED`, `PAYMENT_PARTIALLY_REFUNDED`, `PAYMENT_REFUND_IN_PROGRESS`, `PAYMENT_DELETED`, `PAYMENT_RECEIVED_IN_CASH_UNDONE`, `PAYMENT_CHARGEBACK_REQUESTED`, `PAYMENT_CHARGEBACK_DISPUTE` e `PAYMENT_AWAITING_CHARGEBACK_REVERSAL`. Os avisos de disputa entram na Conciliação para revisão. A vitória da disputa indica espera pelo repasse da adquirente. [Eventos para cobranças do Asaas](https://docs.asaas.com/docs/webhook-para-cobrancas).
- `TRANSFER_CREATED`, `TRANSFER_PENDING`, `TRANSFER_IN_BANK_PROCESSING`, `TRANSFER_BLOCKED`, `TRANSFER_DONE`, `TRANSFER_FAILED`, `TRANSFER_CANCELLED`.

`PAYMENT_CONFIRMED` registra que ainda falta saldo disponível. A baixa financeira ocorre em `PAYMENT_RECEIVED`, após consulta na API. Estornos e divergências vão para revisão operacional; não se desfaz dinheiro já conciliado silenciosamente. Transferências só são concluídas no estado `DONE` confirmado na API.

Eventos requeridos pelo app: `PAYMENT_CONFIRMED`, `PAYMENT_RECEIVED`, `PAYMENT_REFUNDED`, `PAYMENT_PARTIALLY_REFUNDED`, `PAYMENT_REFUND_IN_PROGRESS`, `PAYMENT_DELETED`, `PAYMENT_RECEIVED_IN_CASH_UNDONE`, `PAYMENT_CHARGEBACK_REQUESTED`, `PAYMENT_CHARGEBACK_DISPUTE`, `PAYMENT_AWAITING_CHARGEBACK_REVERSAL`, `TRANSFER_DONE`, `TRANSFER_FAILED` e `TRANSFER_CANCELLED`. A checagem de saúde usa `REQUIRED_WEBHOOK_EVENTS` e alerta se um evento estiver ausente. Na homologação, confirme que o webhook está inscrito nos dois novos eventos de disputa. A lista anterior tinha 109 eventos e foi guardada em `/opt/crediario-boletos/webhook-events-backup-20261113.json` para reversão. Os eventos de Pix Automático (`PIX_AUTOMATIC_WEBHOOK_EVENTS`) foram recusados pelo Asaas ("não disponível para sua conta"). Inscreva-os quando a conta for habilitada. Evento autenticado fora das famílias tratadas responde 200 `ignored`. Corpo malformado continua 400.

Para Pix Automático, a homologação deve conferir também `PIX_AUTOMATIC_RECURRING_PAYMENT_INSTRUCTION_REFUSED` e `PAYMENT_OVERDUE`. O app só publica o código Pix da cobrança original vencida quando o Asaas confirma que não há instrução ativa, o valor coincide com o contrato e o QR está disponível. O vencimento do código respeita a próxima atualização de juros. Valor divergente, QR ausente ou expirado e instrução em andamento exigem conferência. O fluxo conserva o identificador original e não abre uma segunda cobrança. [Instruções do Asaas](https://docs.asaas.com/reference/listar-instrucoes-de-pagamento-pix-automatico), [Pagamento após retentativas](https://docs.asaas.com/docs/pix-autom%C3%A1tico-processo-de-retentativas-jornada-3-api)

O cron prepara as instruções de Pix Automático entre 3 e 10 dias úteis antes do vencimento, usando o calendário de feriados da cobrança. Se o calendário estiver indisponível, o cron registra falha e adia a emissão. A margem de um dia sobre o mínimo documentado pelo Asaas foi preservada. [Implementação do Pix Automático no Asaas](https://docs.asaas.com/docs/pix-automatico-implementacao)

Para novas autorizações, o valor fixo informado ao Asaas precisa coincidir com todas as parcelas, inclusive após a divisão dos centavos. Quando os valores são diferentes, o painel oferece o Pix comum para a entrada. Uma autorização por valor variável exige uma regra própria de consentimento. [Campos da autorização do Pix Automático no Asaas](https://docs.asaas.com/reference/criar-uma-autorizacao-pix-automatico)
Sem configuração ativa, o webhook responde 503. Token incorreto retorna 401 antes de acesso privilegiado. Erros transitórios mantêm o evento pendente e retornam erro para reentrega do Asaas. Conferir a fila e os logs do provedor durante a homologação.

## Conta de recebimento das lojas

No cadastro da loja, cadastrar uma chave Pix com tipo correto ou o WalletId de uma conta Asaas vinculada à estrutura da conta remetente. Apelidos e identificadores do banco anterior não são destinos Asaas válidos e são recusados. Transferências por chave Pix atendem lojas em outras instituições.

A primeira tentativa de envio de uma antecipação aguarda 24 horas do aceite da venda e a confirmação da entrada exigida. O limite de aprovação automática começa vazio. No modo individual, a aprovação e a reserva ocorrem juntas depois da consulta do saldo. Filiais, destinos alterados, discrepâncias e valores sujeitos a segundo aval permanecem na fila do Financeiro. Falhas definitivas de envio automático exigem nova aprovação. O agrupamento segue a aprovação manual e o valor mínimo configurado.

O sistema envia o valor contratual integral do repasse. Exemplo: parcela bruta de R$ 407,91, principal de R$ 300,00 e comissão de R$ 15,00 resultam em R$ 285,00 para a loja. A tarifa do Asaas é custo separado da CredMaisPay.

## Recuperação e substituição

- Timeout não prova que a operação falhou. Uma tentativa incerta é pesquisada/reconciliada; não é reenviada cegamente.
- Se o Pix foi criado e a obtenção do QR falhou, a próxima tentativa recupera a cobrança existente.
- Uma transferência com resposta perdida pode ser recuperada pela referência externa, desde que valor e destino sejam comprovados. Quando não houver prova suficiente nos dados disponíveis, permanece em revisão, sem outro pagamento automático.
- Para substituir cobrança ou mudar sua forma de pagamento, confirmar primeiro o cancelamento sem pagamento no Asaas. O sistema fecha a operação anterior e conserva seu histórico; uma nova emissão recebe identidade diferente.
- Boleto manual ou cobrança de outro provedor não gera uma nova cobrança Asaas automaticamente. Conciliar/cancelar a obrigação anterior antes de substituir.
- O vencimento e as condições enviados são os contratuais. Recusa do Asaas não altera a dívida nem produz um boleto fictício.

## Entrada em operação e validação

1. Criar/aprovar a conta e obter a chave fora do chat.
2. Conferir ambiente, chave Pix da conta quando necessária e permissões de cobrança/transferência.
3. Configurar chave e token no servidor e cadastrar o webhook no Asaas.
4. Conferir destinos das lojas e saldo disponível. Não reutilizar destinos do banco anterior.
5. Homologar emissão, recebimento, duplicidade de eventos, cancelamento, recuperação de falha e repasse com os dados e ambiente autorizados.
6. Ativar somente após conferir os resultados; recriar o serviço com a imagem do mesmo commit e sem build na VPS.

Testes locais com respostas simuladas não comprovam emissão, compensação ou transferência reais. A conta e a chave ainda não estavam disponíveis durante a implementação.

## Banco e validação técnica

Migration: `supabase/migrations/202611090128_asaas_billing.sql`.

Tabelas privadas com RLS: `asaas_operations`, `asaas_receipts`, `asaas_webhook_log`. Apenas o serviço autorizado acessa esses dados; a autorização da sessão ou do token é conferida antes do uso da chave de serviço.

A migration preserva as regras existentes de baixa e cálculo de repasse, troca o provedor ativo na conciliação e adiciona reserva, rastreamento e recuperação. Antes de aplicar em produção: backup pg_dumpall e `psql -v ON_ERROR_STOP=1 --single-transaction`, conforme AGENTS.md. O schema expandido permite rollback da imagem sem remover dados; não apagar operações ou eventos financeiros como rollback.

Testes de contrato: `tests/asaas*.test.mjs`. Verificações SQL de reserva, substituição, isolamento, tarifas e permissões: `tests/db/asaas.sql`, sempre em transação de QA revertida.

## Referências oficiais

- [Boletos](https://docs.asaas.com/docs/cobrancas-via-boleto)
- [Webhooks](https://docs.asaas.com/docs/webhooks-2)
- [Eventos de cobrança](https://docs.asaas.com/docs/webhook-para-cobrancas)
- [Transferências](https://docs.asaas.com/docs/transferencias)
- [Eventos de transferência](https://docs.asaas.com/docs/webhook-para-transferencias)
