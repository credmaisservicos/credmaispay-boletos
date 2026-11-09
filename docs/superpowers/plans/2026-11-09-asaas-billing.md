# Integração Asaas — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Emitir boletos e Pix pelo Asaas e conciliar recebimentos automaticamente, preservando contratos e regras financeiras existentes.

**Architecture:** Implementar um adaptador de cobranças Asaas no servidor, reaproveitando os serviços de precificação e autorização do produto. Persistir o vínculo entre obrigação interna, cliente do provedor, tentativa de emissão e cobrança externa. Um webhook próprio autentica, persiste e processa eventos sem duplicar baixa ou repasse calculado. Não criar um framework genérico de múltiplos bancos.

**Tech Stack:** Next.js 16.4, React 19, TypeScript, fetch nativo, Supabase/Postgres com RLS, testes Node e pnpm.cmd.

**Spec:** `PRODUCT.md`, decisão Asaas de 2026-11-09, e escolhas do usuário nesta sessão: “Boletos, Pix e baixa automática” e “Ainda preciso criar ou aprovar a conta”.

**Status:** Código implementado e testes locais/SQL revertido aprovados; validação final e publicação em espera de configuração em andamento. Homologação financeira real e ativação dependem da conta e chave. Não foram feitas chamadas financeiras reais ao Asaas.

## Restrições globais

- Escopo atualizado pelo usuário: Asaas será o único provedor de boletos, Pix, baixas e repasses. Split, criação de subcontas, cartões e antecipação não são produtos novos desta entrega.
- Preservar autorização nativa, RLS por loja, dinheiro em centavos, percentuais em basis points e decisão humana de crédito.
- Não alterar taxas, valores ou vencimentos já contratados. Não confundir valor bruto da parcela com valor líquido após tarifa do Asaas.
- Tarifas do Asaas são custo da CredMaisPay: registrar o custo separadamente, sem reduzir o repasse da loja ou aumentar a dívida do cliente. Para a baixa e a comissão, usar o valor bruto validado, nunca netValue.
- Chave de API e token distinto do webhook apenas no servidor. Não colocar segredos no chat, logs, URLs ou NEXT_PUBLIC_*.
- Não usar WSL nem Docker Desktop local. Não atualizar dependências por efeito da integração.
- Credenciais ausentes deixam a emissão indisponível com mensagem honesta; não gerar boleto ou Pix simulado.
- Publicação segue artefato do mesmo commit e rollback. Migration exige backup e aplicação transacional conforme AGENTS.md.
- Ler os guias locais do Next.js antes de alterar Server Actions, rotas ou revalidação. Aplicar a skill Postgres antes de implementar a migration.

## Foco de revisão

1. Timeout após criação remota: consultar e reconciliar a tentativa existente, sem criar outra cobrança às cegas.
2. Webhooks repetidos ou fora de ordem: não duplicar baixa, recibo ou repasse e não reabrir obrigação liquidada.
3. Pagamento confirmado versus saldo disponível: não liberar transferência automática por evento de confirmação.
4. Boleto e Pix da mesma dívida: impedir duas cobranças independentes capazes de gerar recebimento duplicado sem tratamento.
5. IDs, referências, valores e lojas divergentes: autenticar e conferir a cobrança na API e em vínculos internos antes de aplicar efeitos financeiros.

## Pontos existentes que precisam mudar

- `src/lib/bank/credmaispay.ts`: contrato atual usa Bearer, HMAC e endpoints específicos do banco antigo. Não basta trocar a URL ou a chave.
- `src/lib/bank/*-charge.ts`: criação de Pix para parcelas, entrada, acordos, quitação, lote, mensalidade e recarga. Mapear cada consumidor antes de selecionar um provedor de cobrança.
- `src/app/api/webhooks/credmaispay/route.ts`: retirar o receptor antigo; usar somente a rota Asaas e preservar registros históricos sem chamadas ao banco anterior.
- `supabase/migrations/202611060123_payment_completion.sql`: funções de pagamento e conciliação contêm restrições explícitas a `credmaispay_bank`. Acrescentar compatibilidade por migration, sem editar migrations aplicadas ou rotular eventos Asaas como banco antigo.
- `src/app/actions/applications.ts`, `agreements.ts`, `fees.ts`, `financial-management.ts` e `operator-tools.ts`: distinguir emissão, registro manual, correção e cancelamento remoto; uma alteração local não pode deixar uma cobrança remota antiga ativa silenciosamente.
- `src/app/api/cron/repasses/route.ts`: usar exclusivamente Asaas, com reserva persistida, conferência de destino e recuperação de resposta perdida.

## Tarefa 1 — adaptador Asaas e configuração

**Arquivos:** criar `src/lib/bank/asaas-api.ts`, `src/lib/bank/asaas.ts`, `tests/asaas.test.mjs`; modificar `.env.example` e `PRODUCT.md`.

- [x] Escrever regressões para ambiente ausente/inválido, centavos, destinos permitidos, erros e timeout sem expor segredos; provar falha antes da implementação.
- [x] Usar os hosts oficiais separados de sandbox e produção. Documentar variáveis de servidor propostas: ASAAS_ENV, ASAAS_API_KEY e ASAAS_WEBHOOK_TOKEN.
- [x] Implementar autenticação e validação de respostas conforme referência oficial atual, com timeout e redirecionamentos recusados.
- [x] Separar cobrança criada, confirmada, recebida, vencida, cancelada e estornada. Validar IDs e valores recebidos.
- [x] Executar os testes focados e registrar o resultado.

## Tarefa 2 — vínculo persistido, emissão de boleto e apresentação

**Arquivos:** criar `supabase/migrations/202611090128_asaas_billing.sql`, `src/lib/bank/boleto-charge.ts`, `src/app/actions/asaas.ts`, `tests/asaas-operations.test.mjs` e `tests/asaas-boleto.test.mjs`; modificar `src/app/operador/solicitacoes/[id]/page.tsx` e os pontos de exibição que precisarem dos novos dados.

- [x] Confirmar que o número da migration continua livre antes de criá-la.
- [x] Definir reservas de emissão, mapeamentos e unicidade com políticas de acesso e funções restritas. Armazenar o provedor explicitamente e preservar identificadores antigos.
- [x] Testar isolamento por loja, concorrência, autorização de operador financeiro, divergência de valor e recuperação de emissão concluída antes de uma falha de rede.
- [x] Cadastrar/localizar o cliente no Asaas e persistir o ID retornado. Reservar a tentativa antes do POST; externalReference ajuda na localização, mas não substitui o controle de duplicidade.
- [x] Emitir boleto para uma obrigação válida e ainda aberta. Persistir ID, PDF, linha digitável, valor e vencimento antes de anunciar sucesso.
- [x] Exibir os dados nos painéis autorizados e no cliente, reutilizando o visual existente. Manter o registro manual claramente distinto da emissão automática.
- [x] Verificar atualização e cancelamento de cobranças; tratar resultado incerto como pendência de conciliação.

## Tarefa 3 — Pix e prevenção de cobrança em duplicidade

**Arquivos:** modificar `src/lib/bank/installment-charge.ts`, `entry-charge.ts`, `payoff-charge.ts`, `bundle-charge.ts`, `store-fee-charge.ts`, `store-credit-charge.ts` e `src/app/api/cron/notificacoes/route.ts`; ampliar `tests/asaas-operations.test.mjs` e `tests/asaas-boleto.test.mjs`.

- [x] Testar reutilização do Pix, expiração, valor atualizado, acordo, entrada, quitação, lote e cobrança já emitida por boleto.
- [x] Compartilhar a mesma obrigação e o controle de tentativa com a emissão de boleto, usando somente as combinações de boleto/Pix suportadas pelo Asaas e pela conta.
- [x] Preservar a validação nativa dos destinos e a precificação em cada consumidor. A chave de servidor não substitui autorização de usuário/token.
- [x] Em fluxos ainda não suportados, informar indisponibilidade explicitamente; não alternar silenciosamente entre provedores ou emitir cobrança fora do controle local.
- [x] Remover o banco legado do cron de repasses e usar Asaas para Pix/WalletId vinculado; configuração incompleta deixa o cron indisponível.

## Tarefa 4 — webhook, baixa e conciliação

**Arquivos:** criar `src/app/api/webhooks/asaas/route.ts`, `tests/asaas-webhook.test.mjs`; ampliar a migration nova e modificar `src/app/actions/reconciliation-resolution.ts` e a listagem de conciliação quando necessário.

- [x] Testar token ausente/inválido, evento repetido, ID desconhecido, valor/cliente divergente, dívida já paga ou cancelada e evento fora de ordem.
- [x] Validar o header asaas-access-token com token próprio, diferente da API Key, antes de processar o evento. Não reutilizar a verificação HMAC do banco antigo.
- [x] Persistir o evento de forma idempotente e responder rapidamente; executar o processamento pendente com mecanismo durável existente ou completar a persistência transacional antes do HTTP 200.
- [x] Confirmar a cobrança na API e validar seu vínculo interno; não usar externalReference do corpo como autorização.
- [x] Registrar PAYMENT_CONFIRMED sem tratá-lo como saldo disponível. Usar PAYMENT_RECEIVED para a baixa financeira desta primeira integração; refletir a confirmação intermediária sem induzir pagamento duplicado.
- [x] Tratar estorno, pagamento externo sem vínculo e diferenças como revisão operacional explícita; não ignorar eventos financeiros desconhecidos silenciosamente.
- [x] Testar tarifa do provedor: para pagamento bruto de R$ 407,91 e repasse contratado de R$ 285,00, uma tarifa de qualquer valor não altera a baixa nem o repasse; reduz somente o resultado da CredMaisPay. Não usar netValue como valor pago pelo cliente.
- [x] Conferir uma única baixa, recibo e cálculo de repasse por obrigação; transferências automáticas usam somente Asaas, conforme ampliação do escopo pelo usuário.

## Tarefa 5 — homologação e entrada em operação

**Arquivos:** atualizar `PRODUCT.md` e criar o relatório de homologação em `docs/qa/`.

- [ ] Implementação local e testes simulados podem avançar sem chave; homologação real e ativação dependem de conta aprovada, credenciais e configuração do webhook.
- [ ] Com a conta disponível, confirmar ambiente e permissões. Guardar segredos no app.env da VPS e no cadastro do webhook, sem exibi-los no chat.
- [ ] Validar emissão, consulta, pagamento e reentrega do webhook em ambiente financeiro autorizado pelo usuário. Não assumir que a escolha anterior de produção para outro banco resolve a configuração da nova conta.
- [ ] Conferir Cloudflare e autenticação do webhook sem remover a proteção geral dos hosts.
- [ ] Executar pnpm.cmd lint, typecheck, testes relevantes e build Linux no CI; revisar o diff e a migration.
- [ ] Fazer backup antes da migration; sincronizar origin/main e publicar o artefato do mesmo commit com rollback e health check conforme autorização contínua.
- [ ] Ativar cobrança somente após homologação. Registrar claramente o que ficou operacional e o que depende da conta/provedor.

## Documentação consultada

- [Cobranças via boleto](https://docs.asaas.com/docs/cobrancas-via-boleto): cliente, cobrança, PDF, linha digitável e condições.
- [Webhooks](https://docs.asaas.com/docs/webhooks-2): persistência, autenticação e reentregas.
- [Eventos para cobranças](https://docs.asaas.com/docs/webhook-para-cobrancas): confirmação não equivale a saldo disponível; recebimento e estornos têm eventos próprios.
- [Autenticação do webhook](https://docs.asaas.com/docs/criar-novo-webhook-pela-api): token próprio no header asaas-access-token.
- [Cobrança duplicada após retry](https://docs.asaas.com/docs/cobran%C3%A7a-duplicada-ap%C3%B3s-retry-sem-idempot%C3%AAncia): consultar resultado anterior e controlar concorrência antes de recriar.
- [Sandbox](https://docs.asaas.com/docs/sandbox): ambiente e credenciais separados.
## Decisões de execução

- Ruling: incluir repasses individuais e agrupados — o usuário determinou que todo o financeiro use Asaas, sem o banco anterior — exige validar os destinos das lojas e habilitação da conta antes de ativar.
- Ruling: remover adaptador, variáveis e rota antiga, preservando migrations e eventos históricos — não reescrever fatos financeiros — cobranças históricas sem vínculo Asaas exigem conciliação antes de substituição.
- Ruling: separar sandbox e produção nos IDs e registros de evento/tarifa — evitar cruzamento de ambientes — trocar de ambiente não reaproveita cobranças de outro ambiente.
- Ruling: nova emissão só após confirmação de cancelamento sem pagamento; repasse incerto exige referência, valor e destino comprovados — evitar cobrança ou transferência duplicada — falta de comprovação mantém revisão operacional.
- Ruling: sem WSL, QEMU, Android emulator ou Docker Desktop; verificações locais leves e sequenciais, SQL no container exclusivo do projeto e build no CI — respeitar a restrição de memória do computador.
- Validação executada: 151 testes Node aprovados; tipos aprovados; testes SQL de reserva, isolamento, substituição, tarifas e permissões aprovados com rollback. Backup protegido do banco criado na VPS.