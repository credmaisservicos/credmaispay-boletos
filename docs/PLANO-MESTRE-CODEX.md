# Plano mestre de correção e conclusão — CredMaisPay Boletos

Versão: 26/11/2026, sobre o commit `c0418e0` do ramo `fullfocussdev/implementacao-auditoria-20261125`; §15A e §15B acrescentadas sobre o HEAD `13ab1341`.

**Andamento:** os commits `39c51ea7` a `13ab1341` já executaram grande parte das fases 0 a 3 (F1-01 a F1-12, F2-01 a F2-17, F3-01 e F3-02, F2-06 em parte). O estado de cada tarefa está em `docs/prompts-entrega/STATUS.md`; **continue de lá**, sem refazer o que está marcado como feito. Prioridade imediata dos novos achados: F15-09 (multa do contrato), F15-15 (horário das cobranças), F15-35 (site copiado), F15-14 (titularidade do Pix) e F15-01 (estornos).
Este documento é a ordem de serviço para o agente de código (Codex) concluir o produto. Ele substitui, para fins de execução, `docs/analise-sistema-2026-11-26.md` e `docs/plano-solucao-completa-2026-11-26.md`, que continuam como contexto.

Base da auditoria: leitura completa do código, das migrations (última definição de cada função) e dos documentos do projeto, em seis frentes: segurança, fluxos de dinheiro e crédito, painel da loja, painel do operador e do dono, app do cliente e equipe de rua, e front/design/desempenho/PWA. Pesquisa externa sobre Play Store, empacotamento de PWA e regulação de crédito. **Nada foi executado** (sem build, servidor, banco ou navegador). Toda afirmação traz arquivo e linha; quando não foi possível confirmar, está marcada **(verificar)**.

---

## 0. Instruções ao Codex (ler antes de tudo)

### 0.1 Regras que não podem ser quebradas

1. Leia `AGENTS.md`, `PRODUCT.md`, `docs/multiple-units.md` e este plano. As regras do `AGENTS.md` prevalecem sobre este plano.
2. Este Next.js (16.4) tem mudanças incompatíveis. Antes de mexer em API do framework, leia o guia em `node_modules/next/dist/docs/`. O middleware é `src/proxy.ts`.
3. No PowerShell use `pnpm.cmd`. Comandos: `pnpm.cmd lint`, `pnpm.cmd typecheck`, `pnpm.cmd test`, `pnpm.cmd build`. Testes SQL locais: `scripts/run-sql-tests-local.mjs` (instruções em `docs/prompts-entrega/STATUS.md`, seção "SQL/RLS em Postgres descartável").
4. Dinheiro sempre em centavos inteiros; percentuais em basis points.
5. Toda tabela nova com RLS. Toda consulta usa `(select private.current_store_id())` para a unidade ativa, nunca `store_id` vindo do navegador.
6. Toda Server Action e rota confere papel e capacidade no servidor (`requireRole`, `storeCan`, `operatorCan`) e, quando grava, no banco também.
7. Decisão de crédito é humana. **Não** crie recusa automática, pontuação ou bloqueio de crédito sem a decisão marcada em **§16**.
8. Asaas é o único provedor financeiro. Integração sem credencial mostra "não configurada"; nunca simule resultado.
9. Mudança de banco só por migration nova (nunca edite migration já aplicada). Cada migration nova tem teste em `tests/db/`.
10. Não publique, não aplique migration em produção, não mexa na VPS e não use GitHub Actions. O processo de publicação está no `AGENTS.md` e só roda quando o usuário pedir.
11. Não rode Docker Desktop, WSL, emuladores ou máquinas virtuais neste computador (16 GB de RAM). No máximo dois processos pesados ao mesmo tempo.
12. Nunca leia, copie ou registre segredos, `.env`, documentos reais ou dados de clientes.
13. Não desligue testes, tipos, lint ou regras de segurança para obter verde. Corrija a causa.

### 0.2 Como executar

- Execute as fases na ordem. Dentro de uma fase, as tarefas sem dependência entre si podem ir em qualquer ordem.
- **Antes de cada tarefa, confirme o problema no código atual.** As linhas citadas são do commit `c0418e0` e podem ter mudado. Se o problema já não existir, marque a tarefa como "já resolvida" no STATUS com a evidência.
- Tarefas marcadas **[DECISÃO Dn]** só podem ser implementadas depois que o usuário responder a decisão `Dn` da §16. Até lá, prepare o que não depende da decisão e siga em frente.
- Um commit por tarefa (ou por grupo pequeno da mesma área), em Conventional Commits, com o ID da tarefa no corpo (ex.: `Refs: F1-03`).
- Registre o andamento em `docs/prompts-entrega/STATUS.md`: ID, situação (feito, já resolvido, bloqueado, não iniciado), arquivos, comandos rodados, resultado e evidência.
- Ao final de cada fase rode `pnpm.cmd lint`, `pnpm.cmd typecheck`, `pnpm.cmd test` e os testes SQL tocados. Ao final do plano, `pnpm.cmd build` também.

### 0.3 Definição de pronto (vale para toda tarefa)

- O problema descrito não se reproduz mais e há teste que falharia sem a correção (Node em `tests/*.test.mjs`, SQL em `tests/db/*.sql` ou roteiro e2e).
- Permissão negada não grava nada. Usuário de uma unidade não lê nem grava outra (teste com duas unidades quando a tarefa toca dados de loja).
- Estados de carregamento, vazio, erro e sucesso existem na tela afetada.
- Textos em português do Brasil, com os termos do glossário (§9.1).
- Documentação responsável atualizada (`PRODUCT.md` para regra de negócio, `AGENTS.md` para comando ou processo, `docs/` para detalhe).

---

## 1. Estado verificado

### 1.1 O que está sólido e deve ser preservado

- **Dinheiro:** parcelas com o resto dos centavos nas primeiras (a soma bate com o total), taxa sobre o valor da venda com a entrada reduzindo só o principal, data de hoje em `America/Sao_Paulo` no SQL e `todayInBrazil` no TS.
- **Asaas sem duplicidade:** `claim_asaas_operation` com advisory lock e hash do pedido, `checkPayment` conferindo cliente, referência, tipo e valor, substituição só depois de cancelamento comprovado, retry com tratamento de 429 nas leituras (`src/lib/bank/asaas-api.ts:60-62`).
- **Webhook Asaas:** token com `timingSafeEqual` e mínimo de 32 caracteres, deduplicação por `event_id`, reconsulta do pagamento antes da baixa, pagamento duplicado ou abaixo do valor vai para revisão.
- **Antecipação:** uma por venda (índice único), nasce no aceite com a entrada paga, aprovação do financeiro, cancelamento bloqueado depois de tentativa de envio.
- **Segurança:** RLS ativa em todas as 172 tabelas de `public`; nenhuma política aberta ao `anon`; funções `security definer` com `search_path = ''`; tokens públicos de 256 bits guardados como SHA-256, com validade, uso único e revogação; login do cliente sem enumeração de CPF; upload com tipo detectado pelos bytes (só PNG, JPEG e PDF); arquivos privados abertos por URL assinada de 60 a 120 s com auditoria; nenhum `fetch` para URL vinda do usuário; e-mails com `escapeHtml`; proteção contra clickjacking.
- **Aceite no balcão exige código enviado ao cliente** (`src/app/actions/store-tools.ts:196`, erro `not_verified`).
- **App do cliente** já tem recibos, declaração de quitação, "nada consta", extrato anual, agenda `.ics`, carnê, simulação de renegociação, troca de contato com código no contato antigo e no novo, lembrete push opcional, exportação e exclusão pela LGPD, contestação ("golpe" e "não reconheço"), ajuste de fonte, ocultar valores e ouvir o contrato.
- **Escala já corrigida** (commits `cd43518` e `c0418e0`): sem `.limit(1000)` nas listas do operador e da loja; relatório mensal em lotes (`src/app/api/cron/resumos/route.ts`, migration `202611260285_monthly_report_batches.sql`); uma trava por job em `deploy/cron.sh`; RPCs de escala do operador (`202611260286_operator_scale.sql`); extratos agrupados (`202611260287`).
- **Usabilidade já corrigida:** máscaras, CEP e `autoComplete` nos formulários públicos; dinheiro sem `type="number"`; `loading.tsx` e `error.tsx` nos links públicos; `PendingFeedback` marcando envios nos painéis; Fixados e Recentes na paleta (`src/components/app-shell.tsx:190-197`).

### 1.2 Resumo dos problemas abertos

| Frente | Crítico/Alto | Médio | Baixo |
| --- | --- | --- | --- |
| Ramos e publicação | 1 | — | — |
| Dinheiro e estados travados | 4 | 4 | 3 |
| Segurança | — | 4 | 8 |
| Risco de crédito e controles do dono | 4 | 3 | — |
| Financeiro, filiais, módulos, front, apps, operação | ver fases | | |

---

## 2. Fase 0 — Base de trabalho e release (fazer primeiro)

| ID | Tarefa | Detalhe | Pronto quando |
| --- | --- | --- | --- |
| F0-01 | **Unificar o código de produção com este ramo** | A produção roda `35b74bf` (derivado de `6387f73`, ramo `ao/boletos-aceite-fixes/release-6387f73`), que diverge deste worktree em ~473 arquivos e tem a Central de Suporte e uma migration 264 em conflito (`docs/prompts-entrega/STATUS.md`, "Pendente"). Fazer o merge dos dois ramos num ramo novo, resolver conflitos preservando as duas funcionalidades, renumerar a migration conflitante sem alterar uma migration já aplicada em produção (conferir a lista aplicada com o usuário) | Um único ramo contém Central de Suporte, correção do convite `35b74bf` e todo o trabalho deste worktree; `lint`, `typecheck`, `test`, testes SQL e `build` passam |
| F0-02 | **Inventário de migrations aplicadas** | Gerar a lista de migrations do repositório e pedir ao usuário a lista aplicada em produção (`select version from supabase_migrations.schema_migrations` ou equivalente usado no projeto). Documentar a diferença em `docs/release/migrations-pendentes.md` | Lista conferida e registrada |
| F0-03 | **Ambiente de homologação isolado** | Hoje a homologação usa contêiner de QA na VPS e Postgres descartável local. Documentar e automatizar um ambiente de homologação permanente dentro do projeto `crediario` (outro banco e outro app, hosts próprios atrás do Cloudflare), com Asaas sandbox. Só preparar scripts e documentação; a criação na VPS depende do usuário | `docs/release/homologacao.md` com passo a passo e scripts revisados |
| F0-04 | **Script de publicação reproduzível** | Transformar o processo do `AGENTS.md` (build local, cópia de `.next/standalone`, `.next/static`, `public` com sha256, imagem `FROM crediario-boletos:release-<atual>`, `verify-candidate.sh`, `activate.sh`) em um script único versionado em `deploy/release/`, com verificação de lockfile inalterado e geração de manifesto | Script roda a seco (`--dry-run`) e gera o manifesto sem tocar a VPS |
| F0-05 | **Remover dependência dos workflows do GitHub** | O usuário proibiu GitHub Actions (`AGENTS.md`). Os arquivos `.github/workflows/docker.yml`, `sql-tests.yml` e `vision.yml` continuam no repositório. Desativá-los (mover para `deploy/legacy-workflows/` com nota) e garantir que os mesmos testes rodem pelo script local | Nenhum workflow ativo; testes equivalentes documentados |

---

## 3. Fase 1 — Dinheiro e estados travados (P0)

| ID | Sev. | Problema (evidência) | Solução | Pronto quando |
| --- | --- | --- | --- | --- |
| F1-01 | Alta | **Quitação antecipada e Pix em lote ficam impossíveis depois que o carnê é emitido.** `reserve_sale_payoff` (última definição em `supabase/migrations/202611160205_payment_creation_claims.sql`) devolve `unavailable` se alguma parcela aberta tem `boleto_url` ou `digitable_line`; `installment_bundle_eligible` (`202611250269_public_payment_link_proof_pause.sql`) exige `boleto_url is null`. Como o cron emite o carnê inteiro após o aceite, o cliente vê o valor da quitação (`customer_sale_payoff`) mas `/api/cliente/quitacao` responde `not_found` | Manter o bloqueio só para boleto **manual** (cobrança sem `provider_charge_id` do Asaas). Para boleto Asaas rastreado, dentro da reserva: cancelar e verificar no Asaas (`cancelOpenCharge`, mesmo padrão de `src/lib/bank/manual-writeoff.ts`), fechar a operação e só então criar o Pix. Se o cancelamento falhar, devolver mensagem clara e não criar o Pix | Teste SQL "carnê emitido, quitação disponível"; teste Node do fluxo com Asaas simulado (cancelamento ok, cancelamento falha, boleto já pago); Pix em lote elegível nas mesmas condições |
| F1-02 | Alta | **Cobrança Asaas que deu timeout na criação fica presa para sempre.** `src/lib/bank/asaas.ts:119-122,135` e `claim_asaas_operation` (`202611220248`): operação `uncertain` com `remote_id null`; novas tentativas listam por `externalReference`, recebem zero e caem em `asaas_creation_pending_reconciliation`. Bloqueia boleto da parcela (heartbeat `boletos` sempre vermelho) e cancelamento da venda (`src/lib/bank/sale-cancellation.ts:65`). A tesouraria manda "Investigar na Conciliação" (`src/app/operador/tesouraria/page.tsx:74`), mas a conciliação não tem esse tipo (`src/lib/operator/reconciliation.ts:2-8`) | (a) Rotina que, depois de 2 h e de duas consultas vazias ao Asaas por `externalReference` com intervalo mínimo de 30 min, marca a operação como `rejected` com motivo e auditoria. (b) Novo tipo `asaas_operation_uncertain` na conciliação, com ação do financeiro "Consultar no Asaas" e "Confirmar que não existe" (com auditoria), e "Vincular cobrança encontrada" quando existir | Teste SQL de transição; teste Node da rotina; item aparece e é resolvido na conciliação |
| F1-03 | Alta | **Antecipação presa em `processing` quando a transferência dá timeout.** `src/app/api/cron/repasses/route.ts` com `transfer()`/`findTransfer` (`src/lib/bank/asaas.ts:211-229`) e `retry_store_payout` (`202611040094`): o retry mantém a mesma chave, não encontra a transferência e continua `processing`. `payout_stuck` aparece na conciliação, mas `src/app/actions/reconciliation-resolution.ts:15` não aceita esse tipo. `findTransfer` só olha 2 páginas (200 registros) | Ação do financeiro "Confirmar que não houve transferência": consulta o Asaas (paginação completa desde a criação), marca `failed` com `key_generation + 1` e auditoria, permitindo novo envio. "Confirmar transferência encontrada": vincula e conclui. Ampliar `findTransfer` para paginar até o fim do intervalo | Teste Node com transferência inexistente, existente e na página 3; teste SQL da transição |
| F1-04 | Alta | **Comissão da equipe de rua pode ser paga antes de a venda se confirmar.** A comissão nasce na criação da venda (gatilho em `202611030059_field_team.sql:111-134`) e `pay_field_commissions` (`202611060120_financial_management_actions.sql`) marca como paga qualquer comissão `pending` cuja venda não esteja cancelada, sem conferir aceite, entrada ou 1ª parcela | **[DECISÃO D1]** Definir quando a comissão fica liberada (recomendado: após aceite do contrato e pagamento da 1ª parcela) e o estorno por inadimplência na 1ª parcela. Implementar estado `blocked` até a condição, liberação automática por rotina, estorno com auditoria e extrato | Teste SQL: comissão não pode ser paga antes da condição; estorno funciona |
| F1-05 | Média | **Pagamento pago no dia útil seguinte a vencimento em fim de semana ou feriado é cobrado com multa.** `private.late_charges_cents` (`202611010020`), `complete_sale` (`202610310015`) e `create_agreement`: vencimento em dia corrido, multa de 2% + juros a partir do dia seguinte | Antes de calcular multa e juros, levar o vencimento para o próximo dia útil (usar a tabela de feriados existente em `operador/configuracoes/feriados`). Aplicar em Pix avulso, quitação, acordo e teto da baixa manual. Não mudar a data impressa no contrato | Teste SQL: vencimento sábado, pagamento segunda sem multa; vencimento em feriado nacional |
| F1-06 | Média | **Mensalidade retroativa ao reativar loja.** `generate_monthly_fees` (`202611170201`) percorre todos os períodos desde `billing_start_on`, criando mensalidades dos meses em que a loja estava inativa | Registrar períodos inativos (início e fim) em `set_store_active`/`set_store_active_reason` e excluí-los da geração; ou gravar `monthly_fee_since` na reativação. Corrigir também cobranças já geradas indevidamente com uma rotina de revisão manual (lista para o financeiro, não cancelamento automático) | Teste SQL: inativa mar–mai, reativada em jun, nenhuma mensalidade de mar–mai |
| F1-07 | Média | **Acordo deixa boleto antigo pagável.** `create_agreement` (`202611030058`) cancela as parcelas no banco, mas as cobranças abertas no Asaas só são canceladas no próximo cron (`stale_installment_boletos`). Pagamento nesse intervalo vira `installment_cancelled` em revisão | Antes da RPC, reservar a venda e cancelar/verificar as cobranças abertas no Asaas, como `cancelSale` faz; se não for possível, bloquear a criação do acordo com mensagem | Teste Node com cobrança aberta e cancelamento com falha |
| F1-08 | Média | **Aprovação expirada fica `approved` para sempre** (nenhuma rotina muda o status) e a loja bloqueada por mensalidade não consegue cancelar a proposta (`src/app/actions/cancellations.ts:33-37`) | Rotina diária marca `expired` quando passa a validade (com notificação à loja); permitir `cancel_application` mesmo com a loja bloqueada (ação que só reduz risco) | Teste SQL da expiração; teste Node do cancelamento com loja bloqueada |
| F1-09 | Média | **Pix da entrada vencido sem reemissão nem aviso.** `src/lib/bank/entry-charge.ts:48-49` devolve `not_needed` quando já existe `entry_charge_id` | Quando o Pix da entrada vence sem pagamento, criar tarefa para a loja e para o operador e oferecer "Gerar novo Pix da entrada" (reemissão idempotente, cancelando o anterior) | Teste Node da reemissão |
| F1-10 | Baixa | **Anomalias do webhook invisíveis** (verificar). `src/app/api/webhooks/asaas/route.ts:89-90` marca como processado o evento cujo status reconsultado diverge; não há tela para `asaas_webhook_anomalies` | Listar anomalias na conciliação com ação "Reprocessar" | Item aparece e reprocessa |
| F1-11 | Baixa | **Parcela exibida com arredondamento para cima.** `apply_decision` (`202611030057`) e `src/lib/billing/payment-terms.ts:51` usam `ceil(total/n)`; telas mostram "3x 334" para total de 1.001 | Exibir "1ª de X e demais de Y" quando houver diferença, em decisão, simulação, proposta e contrato resumido | Teste unitário do formatador |
| F1-12 | Baixa | Filtro de período das fichas usa data UTC (`src/app/loja/fichas/page.tsx:28`) | Usar `todayInBrazil(-dias)` | Teste do intervalo depois das 21 h |
| F1-13 | — | **Homologação financeira ponta a ponta no Asaas** (pendente desde 12/11, `PRODUCT.md`) | Roteiro em sandbox e depois em produção controlada: emissão de boleto e Pix, pagamento, webhook, baixa, cancelamento, acordo, quitação, antecipação enviada e recebida, estorno e contestação. Registrar evidência sanitizada por etapa em `docs/qa/homologacao-asaas.md` | Todas as etapas com evidência; nenhuma marcada "não testada" |

---

## 4. Fase 2 — Segurança

| ID | Sev. | Problema (evidência) | Solução | Pronto quando |
| --- | --- | --- | --- | --- |
| F2-01 | Média | **CSRF por subdomínio nas rotas POST com cookie.** `src/proxy.ts` não confere `Origin`; `readBoundedJson` (`src/lib/http/bounded-body.ts:49`) não exige `application/json`; cookie do cliente `sameSite: "lax"` (`src/lib/customer/session.ts:27`). Afeta `api/cliente/{pedido,anexo,pix,pix-lote,quitacao,aceite,sair}`, `api/solicitacoes/anexo`, `api/suporte/anexo`, `api/operador/atendimentos/anexo`. O servidor é compartilhado com outros projetos do mesmo domínio | No `proxy.ts`, para métodos diferentes de GET/HEAD/OPTIONS em `/api/` (exceto `/api/webhooks/` e `/api/cron/`) e em `/c/` e `/pagar/`, exigir `Origin` igual a `https://STORE_HOST` ou `https://ADMIN_HOST`, senão 403. `readBoundedJson` exige `Content-Type: application/json`. Renomear o cookie para `__Host-cmp_cliente` com migração suave (aceitar o antigo por 30 dias) | Teste: POST com `Origin` de outro subdomínio recebe 403; POST legítimo passa |
| F2-02 | Média | **Ficha pública sem limite por IP e usada para mandar mensagem a qualquer número.** `src/app/api/ficha/[slug]/route.ts:39-84`; limites só por CPF/loja (`insert_pre_application`) | Chamar `checkCustomerRequestOrigin(admin, request, "ficha")` antes do RPC; incluir escopo `ficha` em `consume_customer_login_origin` (migration nova); limite por telefone de destino antes de `sendCustomerMessage`; desafio anti-robô (Cloudflare Turnstile, gratuito) **[DECISÃO D9]** | Teste: 41ª ficha do mesmo IP na hora é recusada; mesmo telefone recebe no máximo N mensagens por dia |
| F2-03 | Média | **Verificação em duas etapas do operador depende de configuração.** `src/lib/auth/access.ts:36-40`, `private.mfa_satisfied` (`202611010030_require_operator_mfa.sql:12-17`), aviso em `src/app/operador/layout.tsx:24` | Tornar obrigatória para todo operador, no código e no banco, sem chave para desligar. Prazo de adesão: na primeira entrada, a única tela disponível é a de cadastrar o fator | Teste SQL: operador sem fator e com aal1 não lê dados; teste Node do redirecionamento |
| F2-04 | Média | **Funções liberadas ao `anon` pelo privilégio padrão** (verificar). `202610310001_initial.sql:915-941` faz `revoke` só `from public`; exemplos: `create_store`, `assign_store_membership`, `set_store_active`, `start_application_review` | Migration: `alter default privileges in schema public, private revoke execute on functions from public, anon`; `revoke execute ... from anon` em todas as funções que não são públicas por desenho; teste SQL que percorre `pg_proc` e falha se uma função não listada como pública tiver `has_function_privilege('anon', ...)`. Confirmar `PGRST_DB_SCHEMAS` sem `private` | Teste SQL novo passa |
| F2-05 | Média | **Exportações sem auditoria.** `src/app/loja/clientes/exportar/route.ts:18-36` exporta até 20 mil clientes com CPF completo, nascimento, telefone e e-mail sem registrar `audit_events`; o mesmo vale para as exportações do operador (só `auditoria/exportar` lê auditoria) | Helper único de exportação que grava auditoria (quem, filtros, linhas, unidade), mascara CPF por padrão com opção "CPF completo" que exige reconfirmação (F2-06) e aplica a permissão correta. A exportação de vendas pagas usa `financeiro_exportar` para decidir `propostas_exportar` (`src/app/loja/vendas-pagas/exportar/route.ts:10-11`): corrigir | Teste: toda rota `*/exportar` grava auditoria (teste que percorre as rotas) |
| F2-06 | Média | **Ações sensíveis sem reconfirmação (step-up).** Não existe janela de validade de MFA em nenhum lugar (sem `reauthenticate`, `amr` ou step-up). Sem reconfirmação: trocar senha (`set-password-form.tsx:36`), remover 2FA (`two-factor-settings.tsx:63`), trocar e-mail (`admin-management.ts:222`), convidar/remover equipe e mudar permissões (`team.ts:32-175`, `network-team.ts:35-111`), exportar dados, alterar Pix de recebimento (operador, `payments.ts:52`), aprovar antecipação, mudar taxas | Helper `requireFreshMfa(context, 300)` que lê `amr` do JWT e exige método `otp`/`totp`/`phone` com menos de 5 min; se vencido, a interface abre diálogo de código (reaproveitar `sendMessageCode` e `mfa.verify` de `src/lib/auth/mfa-channel.ts`). Espelho no banco: `private.recent_mfa(seconds)` sobre `auth.jwt()->'amr'`, chamado nas RPCs sensíveis. Conta sem fator: troca de senha com `auth.reauthenticate()`; para equipe, exportação, Pix e chaves de API, exigir que o responsável cadastre a 2FA. Lista de ações obrigatórias no §4.1 | Teste: cada ação da lista recusa sem MFA recente e aceita com MFA recente |
| F2-07 | Média | **Verificação em duas etapas opcional para lojas.** Só existe `require_operator_mfa` | Obrigatória para responsável de loja que recebe antecipação ou administra equipe **[DECISÃO D2]**; opcional para funcionário. Mesma experiência do operador | Teste igual ao F2-03 para `store_admin` |
| F2-08 | Baixa | Força bruta distribuída no código do cliente: 5 erros por código e 5 códigos por CPF por hora (~600 tentativas/dia por CPF) (`202611010038_customer_app.sql`) | Teto diário de erros por CPF (15 em 24 h) com bloqueio de 24 h e aviso ao contato cadastrado | Teste SQL |
| F2-09 | Baixa | `src/app/c/[token]/pix/route.ts:7` usa `request.json()` sem limite | `readBoundedJson(request, 4_096)` | Teste com corpo grande |
| F2-10 | Baixa | Arquivo gravado no Storage antes de concluir a autorização: `src/lib/customer/attachment.ts:33-35`; `src/app/api/enviar/[token]/route.ts:51` grava até 20 MB antes de conferir o limite de 20 arquivos; os dois `aceite` geram PDF a cada chamada | RPC que confere dono e quantidade antes do upload; PDF do aceite gerado uma vez e reaproveitado | Teste: 21º arquivo recusado sem gravar |
| F2-11 | Baixa | **CSP incompleta e sem HSTS no app.** `next.config.ts:12` só tem `frame-ancestors 'none'` | CSP com nonce via `src/proxy.ts` (`script-src 'self' 'nonce-…' 'strict-dynamic'`, `object-src 'none'`, `base-uri 'none'`, `form-action 'self'`, `connect-src` com o host do Supabase e Asaas quando necessário), primeiro em modo `Report-Only` por uma semana; HSTS (conferir se o Cloudflare já envia) | Cabeçalhos presentes; nenhuma violação no relatório em todas as rotas do smoke |
| F2-12 | Baixa | `/pagar/:token`, `/ficha/:slug` e `/cliente/link` sem `no-store` e `no-referrer` | Mesmo bloco de cabeçalhos de `/c/:token` em `next.config.ts` | Cabeçalhos presentes |
| F2-13 | Baixa | `operator_role ?? "admin"` (`src/app/actions/bureau.ts:29` e ~118 lugares). Hoje sem efeito porque o banco obriga o papel, mas é padrão perigoso | Trocar o fallback pelo menor privilégio (negar) em todos os lugares; helper único `operatorRoleOf(membership)` | Teste: membro sem papel não acessa nada |
| F2-14 | Baixa | Redação de logs rasa (`src/lib/logger.ts:7`): só primeiro nível | Incluir `*.cpf`, `*.token`, `*.email`, `*.phone`, `*.*.token`, `*.*.cpf`, `err.details.*` | Teste do logger com objeto aninhado |
| F2-15 | Baixa | Oráculo de CPF no cadastro de loja (`src/app/actions/store-signup.ts:283`); link de demonstração assinado com `SUPABASE_SECRET_KEY` quando falta `DEMO_LINK_SECRET` (`src/lib/preview/demo-link.ts:8`) | Mensagem genérica para documento já cadastrado; exigir `DEMO_LINK_SECRET` próprio (sem fallback) | Teste |
| F2-16 | — | Configuração externa (verificar, sem alterar produção): limites do GoTrue (`GOTRUE_RATE_LIMIT_*`) e IP real atrás de Cloudflare/Traefik; `api.sejacredmais.com` com `cloudflare-only`; regras do Cloudflare (WAF, rate limit em `/entrar`, `/api/cliente/entrar`, `/api/cliente/codigo`, `/api/ficha`) | Documento `docs/security/configuracao-borda.md` com o estado conferido e as mudanças propostas para o usuário aplicar | Documento revisado pelo usuário |
| F2-17 | Baixa | Identidade aceita foto enviada e não só câmera (`src/app/api/identidade/[token]/route.ts:93-99`) | Marcar a origem da imagem na evidência e mostrar ao analista "foto enviada (não capturada ao vivo)" | Analista vê a origem |
| F2-18 | — | **Teste de invasão externo** antes de abrir as lojas de aplicativo e a API pública | Contratar ou executar teste de invasão com escopo: painéis, links públicos, API v1, webhooks, app Android. Corrigir achados | Relatório com achados altos resolvidos |

### 4.1 Ações que exigem reconfirmação por código (F2-06)

Loja: trocar senha; remover ou trocar verificação em duas etapas; trocar e-mail ou telefone da conta; convidar, remover ou mudar permissão de equipe; pedir troca da conta Pix de recebimento; exportar clientes com CPF completo; criar, ver ou revogar chave de API; cadastrar URL de webhook.
Operador: aprovar antecipação; baixa manual e baixa por perda; mudar taxas, aprovação automática ou política de crédito; alterar Pix de recebimento de loja; mudar papel de operador; exportar dados com CPF; resolver item financeiro da conciliação.
Cliente: já tem código para troca de contato; acrescentar código no aceite pelo app quando a sessão tiver mais de 15 min **[DECISÃO D3]**.

---

## 5. Fase 3 — Risco de crédito e controles do dono

| ID | Sev. | Problema (evidência) | Solução | Pronto quando |
| --- | --- | --- | --- | --- |
| F3-01 | Alta | **Limite por CPF não é aplicado.** `cpf_credit_limits` existe, mas nenhuma decisão (`review_application`) nem a aprovação automática (`202611220256_...evidence_gate.sql:36-46`) o confere; na tela é só informação (`src/app/operador/analise/page.tsx:145`) | Na decisão: calcular a exposição aberta do CPF (todas as lojas) e mostrar "limite X, em aberto Y, esta venda Z". Aprovação automática nunca aprova acima do limite. Aprovação humana acima do limite exige justificativa registrada **[DECISÃO D4]** (bloquear ou só alertar) | Teste SQL: aprovação automática recusa a automação (manda para análise humana) acima do limite |
| F3-02 | Alta | **Sem teto de exposição por loja.** Só concentração informativa (`src/app/operador/indicadores/page.tsx:35,129`) | Campo "teto de carteira em aberto" por loja; alerta na fila e na decisão quando a venda ultrapassar; aprovação automática não aprova acima do teto | Teste SQL |
| F3-03 | Alta | **Sem aprovação dupla (quem faz não aprova).** `approve_store_advance` exige uma aprovação (`202611130184_audit_fixes.sql`); baixa por perda (`src/app/operador/vencidas/page.tsx:213`), mensalidade paga manualmente (`src/app/operador/mensalidades/page.tsx:157`), taxas e aprovação automática têm um responsável só | Tabela `dual_approvals` (ação, objeto, pedido por, aprovado por, valor). Acima de um valor configurável, a ação fica "aguardando segunda aprovação" e outra pessoa com o papel certo aprova. Aplicar a antecipação, baixa manual, baixa por perda, mensalidade manual, mudança de taxa e de aprovação automática | Teste SQL: a mesma pessoa não consegue aprovar o próprio pedido |
| F3-04 | Média | **Sinais de fraude fracos e escondidos.** `operator_similar_customers` (`202611120172_sales_customers_module.sql`) compara só telefone ou nome + nascimento, varre a tabela inteira a cada carga e corta em 300 grupos sem avisar; o alerta não aparece na fila nem na ficha | Tabela de sinais materializada por rotina (telefone, e-mail, CEP + número, aparelho/IP do envio, conta bancária dos extratos, mesma selfie com outro CPF quando a visão estiver homologada); selo "cadastro parecido" na fila e na ficha com link para a comparação; paginação real | Teste SQL com casos de cada sinal |
| F3-05 | Média | **Papéis do operador amplos demais.** Só admin, analista e financeiro (`src/lib/operator/permissions.ts`, `202611010025_operator_roles.sql:11`); todo operador abre documentos de crédito (`src/app/api/documentos/[id]/route.ts:13`) | Novos papéis: cobrança, atendimento, auditor (somente leitura). Matriz de capacidades documentada em `docs/operator-roles.md`. Documento de crédito e CPF completo só para quem precisa (análise e auditor; financeiro vê mascarado) | Teste por papel em cada rota de documento |
| F3-06 | Média | **Revisão periódica de acessos** inexistente | Tela "Revisar acessos" a cada 90 dias para admin (operadores e lojas): lista quem tem acesso, último login, papel; desativar com um clique | Lembrete e tela funcionando |
| F3-07 | — | **Pontuação interna e Open Finance** | **[DECISÃO D5]** Não implementar sem decisão. Se aprovado, só como sugestão (igual ao parecer da IA) | — |

---

## 6. Fase 4 — Financeiro (loja e dono)

### 6.1 Loja — básico que falta

| ID | Problema (evidência) | Solução | Pronto quando |
| --- | --- | --- | --- |
| F4-01 | Extrato de antecipações filtra só pela data de geração (`src/app/loja/repasses/page.tsx:231`); OFX sem período e falha acima de 5.000 (`src/app/loja/repasses/ofx/route.ts:13-14`) | Filtro por data do crédito e por data de geração, com período livre; OFX e CSV respeitando o filtro, paginados no banco sem teto | Teste: exportação de 20 mil linhas |
| F4-02 | Sem conciliação previsto × recebido | Coluna "previsto para" (referência de 24 h, `repasses/page.tsx:152`) e "creditado em" (`completed_at`) com atraso destacado; filtro "atrasadas" | Tela e teste de cálculo |
| F4-03 | Sem comprovante da transferência (nenhum `end_to_end`/comprovante) | Gravar o identificador da transferência do Asaas (e o end-to-end do Pix quando o Asaas fornecer) e gerar comprovante em PDF por antecipação | PDF baixável na linha |
| F4-04 | Conta Pix de recebimento cadastrada por conversa no suporte (`repasses/page.tsx:188`); operador grava validando só o tipo (`payments.ts:52-56`, `202611170201:324`), sem avisar a loja | Formulário "Pedir troca da conta de recebimento" na loja (tipo e chave com validação, titularidade CNPJ/CPF da loja, reconfirmação F2-06); pedido vai ao financeiro, que aprova com aprovação dupla (F3-03); loja recebe aviso por e-mail e WhatsApp em toda troca, com prazo de 24 h para contestar antes da primeira antecipação na conta nova | Teste do fluxo completo |
| F4-05 | Contestação só por "Pedir ajuda" | Formulário de contestação ligado ao `payout_id` (motivo, valor esperado, anexo), com status e resposta do financeiro | Teste |
| F4-06 | Caixa só de um dia e sem saídas, embora a permissão `caixa_lancar` prometa "entradas e saídas" (`src/lib/store/permissions.ts:39`, `src/app/loja/caixa/page.tsx:42`) | Lançamento de saída, sangria e suprimento; abertura e fechamento do caixa com conferência; período livre; CSV | Teste |
| F4-07 | Visão "Financeiro" presa a um dia (`src/app/loja/financeiro/page.tsx:19,41`) | Período livre (padrão: mês atual) e comparação com o período anterior | Tela |
| F4-08 | Sem recibo da venda nem nota da mensalidade | Recibo da venda (PDF) para o cliente; recibo da mensalidade paga; nota fiscal de serviço da CredMaisPay **[DECISÃO D6]** (emissor de NFS-e) | PDFs baixáveis |
| F4-09 | Relatórios só com atalhos de período (`src/app/loja/relatorios/page.tsx:84`) | Período livre; relatórios por vendedor, produto e segmento; exportação | Tela e CSV |
| F4-10 | Cobranças (atraso) sem filtros (`src/app/loja/cobrancas/page.tsx:20`, `p_query:""` fixo) | Filtros por dias de atraso, valor e cliente; exportação; continua só informativo (a loja não cobra) | Tela |

### 6.2 Loja — avançado

| ID | Solução |
| --- | --- |
| F4-11 | Fluxo de caixa projetado da loja: antecipações previstas, mensalidades e consultas a pagar, por dia e semana |
| F4-12 | DRE simples por período: vendas, comissão, mensalidade, consultas, resultado |
| F4-13 | Comparativo entre unidades (gráfico e tabela), com exportação |
| F4-14 | Inadimplência da carteira da loja, só informativa, com série histórica mensal |
| F4-15 | Metas financeiras por unidade e período (valor vendido, aprovação) — sem ranking de pessoas enquanto o `PRODUCT.md` mantiver ranking fora da experiência inicial |

### 6.3 Dono e operador

| ID | Problema (evidência) | Solução |
| --- | --- | --- |
| F4-16 | P&L de caixa sem receita de juros separada (`src/app/operador/relatorios/page.tsx:96-119`) e sem custos automáticos de IA, bureau e WhatsApp (tokens só no log, `src/lib/ai/document-precheck.ts:73`; categorias fixas em `src/lib/operator-modules.ts:1`) | Separar principal e acréscimo em cada recebimento; gravar uso e custo de IA (tokens × preço configurado), bureau e mensagens por proposta e por loja; P&L por competência e por caixa, por loja e segmento |
| F4-17 | PDD com percentuais fixos no código (`relatorios/page.tsx:13-19`), sem roll rate | Percentuais configuráveis por faixa com histórico; roll rate mensal; aging filtrável por loja e segmento |
| F4-18 | Safra sem FPD/SPD | Inadimplência da 1ª e 2ª parcela por safra, loja, segmento e vendedor de rua |
| F4-19 | Projeção de caixa supõe 100% de pagamento (`src/app/operador/tesouraria/page.tsx:79-107`) | Projeção ajustada pela inadimplência histórica, cruzada com o saldo Asaas, com folga em D+7 e D+30 |
| F4-20 | Mensalidades em "Lojas" | Também acessível em Financeiro (mesma URL, sem duplicar a tela) |

---

## 7. Fase 5 — Matriz e filiais

Existe: `parent_store_id` com antecipação direcionada ao Pix da matriz (`202611170201:29-37,234`), `store_branch_access`, `/unidades` (lista, resumo, solicitações, financeiro, equipe), filtro por unidade e período (`network-overview.tsx:45-79`), convite de equipe com perfil por unidade (`src/app/actions/network-team.ts:35-111`), rede ligada pelo operador, pedido de nova unidade com aprovação (`src/app/actions/units.ts:59`).

| ID | Solução | Pronto quando |
| --- | --- | --- |
| F5-01 | Exportar o consolidado da rede (CSV e OFX) com filtros por unidade e período | Teste |
| F5-02 | Comparativo visual entre filiais (vendas, aprovação, antecipações, atraso informativo) | Tela |
| F5-03 | Catálogo compartilhado: a matriz publica produtos para as filiais (cópia com vínculo; filial pode ajustar preço se a matriz permitir) | Teste de isolamento: filial não altera produto de outra |
| F5-04 | Transferir cliente entre filiais da mesma rede, com auditoria e consentimento registrado; vendas continuam na filial de origem | Teste |
| F5-05 | Mensalidades das filiais vistas pela matriz, com total e pagamento conjunto (um Pix para várias mensalidades) | Teste |
| F5-06 | Responsável da rede com edição nas filiais (hoje só leitura, `docs/multiple-units.md:141`), por permissão explícita | Teste por perfil |
| F5-07 | Quadro de permissões individuais por unidade (`docs/multiple-units.md:125`) | Tela |
| F5-08 | Pedido de nova filial pela matriz com Pix da matriz já preenchido e dados para conferir | Teste |
| F5-09 | Atualização em tempo real das unidades extras sem recarregar (`docs/multiple-units.md:142`) | Teste manual em duas abas |

---

## 8. Fase 6 — Importação, API pública, documentação para empresas e integrações

### 8.1 Motor de importação (uma esteira para todas as entradas)

Situação: importação de clientes só por CSV com 5 colunas e 500 linhas, gravação linha a linha, conferência de CPF limitada a 5.000 (`src/app/actions/wave3.ts:57-77`), e-mail inventado `sem-email+CPF@cliente.invalid` (`wave3.ts:72`); produtos só um a um.

| ID | Tarefa | Detalhe |
| --- | --- | --- |
| F6-01 | Tabelas `import_jobs` e `import_rows` com RLS por unidade; retenção de 30 dias para `import_rows` | Migration + teste SQL de isolamento |
| F6-02 | RPC de gravação em lotes de 500 com `insert ... on conflict (store_id, cpf)` (clientes) e `(store_id, sku)`/código de barras (produtos); modo "criar e completar vazios" por padrão, "sobrescrever" opcional | Confere capacidade `clientes_importar` e nova `produtos_importar` |
| F6-03 | Assistente: enviar arquivo, ligar colunas (reconhecimento por sinônimos: "Nome/Cliente/Razão social", "Celular/Fone/WhatsApp"...), modelo de ligação salvo por loja, prévia com novos/alterados/erros, gravação, relatório e planilha de erros para corrigir | Mesma validação `zod` dos formulários |
| F6-04 | Formatos: CSV (`;` e `,`, UTF-8 e Latin-1), Excel `.xlsx` (dependência `exceljs`, MIT, carregada só nessa tela), JSON | Teste com arquivos de exemplo em `tests/fixtures/import/` |
| F6-05 | Clientes com todos os campos do cadastro (endereço, renda, profissão, observações); e-mail vazio permitido (migration para aceitar nulo e remover o e-mail inventado dos registros existentes) | Teste |
| F6-06 | NF-e XML de compra para produtos: nome, EAN/GTIN, NCM, unidade, quantidade e custo; preço sugerido pela margem padrão; entrada opcional no estoque; vários XML de uma vez | Teste com XML de exemplo sintético |
| F6-07 | Processamento em segundo plano acima de 2.000 linhas, com progresso e aviso ao terminar | Teste com 20 mil linhas |
| F6-08 | LGPD: confirmação de base legal antes de importar; importados não recebem marketing até consentir; auditoria | Teste |
| F6-09 | Copiar catálogo da matriz para filial (liga com F5-03) | Teste |

### 8.2 API pública v1

| ID | Tarefa | Detalhe |
| --- | --- | --- |
| F6-10 | Chaves de API por unidade | Tabela `api_keys` (prefixo visível `cmp_live_`/`cmp_test_`, hash SHA-256, escopos, criada por, último uso, revogada em). Criada pelo responsável em "Minha loja › Integrações" com reconfirmação (F2-06); valor mostrado uma vez |
| F6-11 | Autenticação e limites | `Authorization: Bearer <chave>`; resolução da unidade pela chave no servidor; limite por chave (ex.: 600 req/min) e por IP no banco; registro de uso |
| F6-12 | Endpoints | `POST /api/v1/clientes` e `POST /api/v1/produtos` (um ou lote de até 500, pela mesma esteira F6-02), `GET /api/v1/clientes/{cpf}`, `GET /api/v1/produtos?sku=`, `GET /api/v1/solicitacoes/{protocolo}` (status), `GET /api/v1/vendas?desde=` (resumo, sem dados de crédito), `GET /api/v1/antecipacoes?desde=` |
| F6-13 | Contrato | `Idempotency-Key` obrigatório em POST (tabela de idempotência por chave e unidade, 24 h); erros em `application/problem+json` (RFC 9457) com código estável; paginação por cursor; datas ISO 8601 com fuso; dinheiro em centavos; versão no caminho (`/v1`) e política de depreciação documentada |
| F6-14 | Webhooks de saída | Cadastro de URL por unidade (HTTPS obrigatório, reconfirmação), eventos `solicitacao.aprovada`, `solicitacao.recusada`, `contrato.aceito`, `parcela.paga`, `antecipacao.enviada`; assinatura HMAC-SHA256 com carimbo de tempo no cabeçalho; tentativas com espera crescente por até 24 h; registro de entregas com "reenviar"; bloqueio de IPs privados no destino (proteção contra SSRF) |
| F6-15 | Ambiente de testes | Chaves `cmp_test_` apontando para o ambiente de homologação (F0-03), nunca para a produção |
| F6-16 | Conectores de ERP | **[DECISÃO D7]** escolher 1 ou 2 sistemas usados pelas lojas atuais; só depois de F6-10 a F6-14 |

### 8.3 Documentação para empresas

| ID | Tarefa | Detalhe |
| --- | --- | --- |
| F6-17 | Especificação OpenAPI 3.1 gerada a partir dos esquemas `zod` (Zod 4 tem `z.toJSONSchema`), servida em `/api/v1/openapi.json` e versionada em `docs/api/openapi.json` | Teste que falha se a especificação divergir dos esquemas |
| F6-18 | Portal do desenvolvedor em `/desenvolvedores` (página pública, estática): visão geral, autenticação, limites, idempotência, erros, cada endpoint com exemplo de requisição e resposta em `curl` e JavaScript, webhooks com verificação de assinatura, ambiente de testes, changelog | Página gerada da mesma especificação |
| F6-19 | Versão em PDF da documentação (impressão da página com CSS de impressão, gerada no build e baixável) | PDF atualizado a cada versão |
| F6-20 | Guia de importação por arquivo (para quem não tem API): modelos CSV e Excel para clientes e produtos, dicionário de campos, exemplos, erros comuns, NF-e | Modelos baixáveis na tela de importação e no portal |
| F6-21 | Coleção para teste manual (arquivo `.json` para ferramentas como Insomnia/Postman) gerada da especificação | Baixável no portal |

---

## 9. Fase 7 — Front, design system, linguagem e navegação

### 9.1 Glossário único (aplicar em `src/lib/ui/labels.ts` e em todas as telas)

| Termo oficial | Significa | Substitui |
| --- | --- | --- |
| Solicitação | Pedido de crédito da loja ou da ficha | proposta, ficha (a ficha vira "solicitação recebida pelo link") |
| Antecipação | Dinheiro que a CredMaisPay paga à loja por venda | repasse, recebimento, pagamento à loja |
| Envio da entrada | Loja repassa à CredMaisPay a entrada recebida no balcão | "repasse da entrada" |
| Buscar cliente pelo CPF | `/loja/consulta` | "Ver cadastro pelo CPF", "Consultar CPF no crediário" |
| Consulta de crédito (bureau) | `/loja/consultas` | "Consultas de crédito" sem qualificação |
| Lista de conferência | — | checklist |

**[DECISÃO D8]** confirmar os termos antes de aplicar.

### 9.2 Tarefas

| ID | Problema (evidência) | Solução |
| --- | --- | --- |
| F7-01 | Três camadas redefinem os mesmos tokens (`src/app/layout.tsx:6-11`, `globals.css:3-42`, `mono.css:5-9`, `skin.css:5-18`); `skin.css` vence por `html:root` | `src/styles/tokens.css` único (cor, espaço 4–48, raio 8/12/20/999, tipografia 12–32, alvo 44 px, movimento, breakpoints 560/850/1100); temas claro, escuro e contraste redefinem só tokens; `@theme inline` do Tailwind aponta para eles |
| F7-02 | 133 arquivos CSS (927 KB); `globals.css` (168 KB) e `mono.css` (185 KB) em todas as rotas; ~213 classes mortas em `mono.css` e ~87 em `globals.css` (estimativa); 875 cores fixas; 1.039 raios fixos; 44 tamanhos de fonte | Codemod para tokens, arquivo por arquivo; remoção de classes mortas conferidas uma a uma; separar CSS por painel |
| F7-03 | Borda dos campos com contraste 1,23:1 (`globals.css:258`, `skin.css:67`), abaixo de 3:1 (WCAG 1.4.11) | Token `--line-strong` para campos |
| F7-04 | Primitivos ausentes: sem `PageHeader` (3 padrões: `ob-hello` 110 páginas, `page-heading` 42, `settings-page-heading` 23), `EmptyState` (~25 variantes), `Badge` (7 classes), `DataTable`, `Notice`/`Toaster` (4 toasts diferentes), `Dialog`/`Menu` (10 `<dialog>`, 4 `role="dialog"` próprios, 250 `<details>` como menu) | Criar em `src/components/ui/`: `Button`, `Field`, `MoneyInput` (com `parseMoneyCents`), `PageHeader`, `Card`/`BentoCard`, `DataTable` (com `caption`, modo cartão no celular), `FilterBar`, `StatusBadge` (texto obrigatório), `EmptyState`, `Notice`, `Toaster`, `Dialog`, `ConfirmAction` sobre `Dialog`, `Menu`, `BottomNav` (loja, cliente e rua) |
| F7-05 | `window.confirm` em `src/app/operador/configuracoes/settings-actions.tsx:24,31` e `src/components/application-form.tsx:362,380,388` | `ConfirmAction` |
| F7-06 | Formatadores duplicados: 43 `style:"currency"`, 135 `Intl.DateTimeFormat`, 46 "hoje em São Paulo"; já existem `formatCents`/`brl` (`labels.ts:280-285`), `csvMoney` (`src/lib/csv.ts:3`), `todayInBrazil` (`labels.ts:298`) | `src/lib/format.ts` único e codemod, com teste unitário (dinheiro) |
| F7-07 | `.page-content table{display:block}` (`globals.css:1361`) tira semântica de tabela; só 9 de 64 tabelas têm modo cartão | `DataTable` com rolagem envolvente; modo cartão nas telas do balcão |
| F7-08 | Shell client com a navegação dos dois painéis (~31 KB) e `StoreTour`/`InstallApp` também no operador (`src/components/app-shell.tsx:3-23`) | Navegação filtrada vinda do layout do servidor; tour e instalação com `next/dynamic` só na loja |
| F7-09 | `src/components/application-form.tsx` monolítico (959 linhas, client); `product-form.tsx:8` importa `niches.ts` inteiro (35 KB) | Dividir por etapa, upload e câmera sob demanda; nicho atual por prop |
| F7-10 | Ficha do operador com ~7 consultas em sequência e `platform_settings` lido 3 vezes (`src/app/operador/solicitacoes/[id]/page.tsx:93-95,111,136,183,188`) | `Promise.all` e leitura única; ficha em abas (Análise · Venda e cobrança · Antecipação · Histórico) |
| F7-11 | Páginas grandes com regra de negócio dentro: `operador/solicitacoes/[id]` (592), `loja/solicitacoes/[id]` (481), `operador/lojas/[id]` (427), `loja/repasses` (413), `loja/page.tsx` (372), `operador/fila` (349) | Mover carregadores para `src/lib/<domínio>/load-*.ts` (padrão de `loadSaleContexts`) |
| F7-12 | Sem `global-error.tsx` nem `src/app/unidades/error.tsx`; `/rua` sem `PendingFeedback` e sem "Pular para o conteúdo" (`src/app/rua/layout.tsx:19-27`) | Criar |
| F7-13 | Alvos de toque de 38–40 px (`globals.css:1830-1833`) abaixo da meta de 44 px | `--hit: 44px` em `@media (pointer: coarse)` |
| F7-14 | `mono.css:6` aponta para `--font-geist` não carregada; dois blocos de cores escuras divergentes (`globals.css:1733-1738` × `skin.css:14-18`); tema contraste com ~14 regras | Corrigir com F7-01 |
| F7-15 | Sem cache: 449 `revalidatePath` e nenhum `"use cache"` | Cache com tag para `platform_settings`, nichos e catálogo (ler o guia do Next 16 antes) |
| F7-16 | Glossário (§9.1) e status com dono: hoje só `needs_information` diz "sua vez" (`labels.ts:13`) | Todos os status dizem quem age, por painel; antecipação "Pendente" vira o motivo real; parcela "Programada/Enviada" vira "Boleto enviado ao cliente" |
| F7-17 | Caminhos de volta errados: Cobranças diz "Clientes" mas fica em Dinheiro (`src/app/loja/cobrancas/page.tsx:32` × `navigation.ts:44`); Orçamentos (`orcamentos/page.tsx:55`) e Pós-venda (`pos-venda/page.tsx:49`) dizem "Solicitações" | Corrigir os caminhos pelo grupo real do menu |
| F7-18 | `/loja/modulos` não lista os módulos de Ajuda (`modulos/page.tsx:9`) | Listar todos, incluindo Ajuda e Suporte |
| F7-19 | Duplicados no operador: Caixa/Pendências/Tarefas; Painel/Indicadores/TV; Financeiro (visão)/Tesouraria/Fechamento; Envios/Avisos automáticos/Mensagens; Restrições/Consultas/CPF; Comunicados × `configuracoes/avisos`; Indicações × `configuracoes/indicacoes`; "Notas internas" duas vezes (`src/app/operador/lojas/[id]/page.tsx:248,370`). No cliente: Histórico, Pagamentos?pagos e Documentos | Sem remover páginas: abas ligando as telas irmãs com uma linha "para que serve"; uma lista "Hoje" que agrega Caixa, Pendências e Tarefas; "Visão do CPF" única que agrega restrição, limite, exposição, bureau e vínculos; remover só a seção duplicada "Notas internas" |
| F7-20 | Fora do lugar: Mensalidades em Lojas (deveria estar também em Financeiro); Rua e Funil em "Mais ferramentas", e Funil exige permissão de financeiro (`src/app/operador/funil-comercial/page.tsx:7`); Mensagens/WhatsApp em Cobrança; Contatos inválidos em Clientes; "Saúde do sistema" dentro de Auditoria e com nome parecido com "Saúde das lojas" | Grupo "Rede e vendas" (Rua, Funil, Prospecção); Mensagens e WhatsApp em Configurações › Integrações; Contatos inválidos também em Cobrança; renomear "Saúde do sistema" para "Monitoramento do sistema" |
| F7-21 | Mural e Metas/ranking no menu da loja (`navigation.ts:91-92`), contra o `PRODUCT.md` | **[DECISÃO D10]** mover para "Mais ferramentas" ou atualizar o `PRODUCT.md` |
| F7-22 | Home da loja com muitos blocos e faixas | Bloco "Agora" que junta as faixas por prioridade; blocos recolhíveis lembrando a escolha |

---

## 10. Fase 8 — Completar cada painel (sem remover funções)

### 10.1 Loja

| ID | Módulo | Falta |
| --- | --- | --- |
| F8-01 | Fichas online | Ações em lote (descartar, atribuir) |
| F8-02 | Solicitações | Recibo da venda; linha do tempo de taxa e comissão por venda |
| F8-03 | Clientes | Transferência entre filiais (F5-04); pedido de mesclagem de duplicados ao operador |
| F8-04 | Produtos | Importação/exportação (F6); ajuste de preço em lote; catálogo da rede (F5-03) |
| F8-05 | Orçamentos | Enviar orçamento por WhatsApp e PDF; confirmar que "converter em solicitação" leva todos os dados |
| F8-06 | Funil e Desempenho | Vendedores vindos de vínculo de unidade ficam de fora (`funil-comercial/page.tsx:21`, `desempenho/page.tsx:54`, verificar): usar a lista da unidade ativa; exportação |
| F8-07 | Pós-venda | Prazo e filtros por situação |
| F8-08 | TV | Total de aprovadas limitado a 500 (`tv/page.tsx:20`): contar no banco |
| F8-09 | Recompra | Marcar como contatado; exportação; envio em lote respeitando consentimento |
| F8-10 | Avisos | Preferências por tipo de aviso (o que chega por e-mail, WhatsApp, push) |
| F8-11 | Ajuda | Central única com abas (Guia, Treinamento, Novidades, Suporte); tour corrigido e aberto uma vez no primeiro acesso |
| F8-12 | Limite disponível do cliente e recompra sem reenviar documentos | **[DECISÃO D11]** |

### 10.2 Operador e dono

| ID | Módulo | Falta |
| --- | --- | --- |
| F8-13 | Fila e Análise | Selo de cadastro parecido (F3-04), limite de CPF e teto da loja (F3-01/02) na tela de decisão |
| F8-14 | Pré-aprovados | Validade e revogação em lote |
| F8-15 | Cobrança | Exportação para assessoria; negativação e protesto **[DECISÃO D12]** (exige contrato com birô, aviso prévio ao consumidor e baixa automática quando paga) |
| F8-16 | Lojas | Teto de exposição, inadimplência e safra da loja na ficha |
| F8-17 | Equipe | Produtividade da cobrança por pessoa (contatos, promessas, valor recuperado); prazo de resposta por fila com alerta |
| F8-18 | Ações em lote | Aprovar antecipações em lote (depois da aprovação dupla), filtros salvos em Cobrança, Vencidas e Lojas |
| F8-19 | Suporte e atendimentos | Prazo de resposta (SLA) visível |

### 10.3 Cliente

| ID | Falta |
| --- | --- |
| F8-20 | Botão grande "Pagar próxima parcela" no início, Pix em um toque, boleto como segunda opção |
| F8-21 | Adesão ao Pix Automático pelo próprio cliente para as parcelas (hoje só a entrada, iniciada pela loja ou operador, `src/app/actions/payments.ts:13`) |
| F8-22 | Troca de vencimento pelo próprio cliente dentro de regras, com nova simulação **[DECISÃO D13]** |
| F8-23 | Renegociação: mostrar o custo total do acordo antes do envio (verificar `renegotiationPlan(...,0)`) |
| F8-24 | `/pagar/[token]`: link para recibo depois de pagar |
| F8-25 | "Mais" separado em seções (Minha conta · Ajuda · Ofertas e indicações) |
| F8-26 | Identidade encadeada ao aceite: terminou a selfie, segue direto para o contrato **[DECISÃO D14]** |
| F8-27 | Link de aceite vencido com botão de WhatsApp da loja |

### 10.4 Equipe de rua

| ID | Falta |
| --- | --- |
| F8-28 | Comissões: liberação e estorno (F1-04), fechamento por período, informe em PDF, pagamento por Pix pelo Asaas **[DECISÃO D1]** |
| F8-29 | Metas em valor e de qualidade (inadimplência da carteira do vendedor) |
| F8-30 | Ver andamento das solicitações enviadas pelo vendedor |
| F8-31 | Agenda com WhatsApp direto e uso sem internet (fila local de fichas) |

---

## 11. Fase 9 — Escala e robustez restantes

| ID | Problema | Solução | Pronto quando |
| --- | --- | --- | --- |
| F9-01 | Webhook Asaas processado na hora, sem fila; 503 no banco pausa a fila do Asaas (`src/app/api/webhooks/asaas/route.ts:28`) | Gravar o evento em `asaas_webhook_log` e responder 200; rotina processa em ordem por cobrança com `skip locked` | Teste com banco indisponível no processamento |
| F9-02 | Carnê inteiro emitido de uma vez; 6 a 8 consultas sequenciais por boleto (`src/lib/bank/boleto-charge.ts:12-30,111`) | Emitir por janela de vencimento (próximos 45 dias) **[DECISÃO D15]**; uma RPC devolve tudo que a emissão precisa | Teste de vazão com 10 mil parcelas no banco local |
| F9-03 | Índice para buscas entre lojas por `installments(status, due_on)` (verificar com `EXPLAIN`) | Migration com índice se o plano mostrar varredura | `EXPLAIN` antes e depois em `docs/qa/` |
| F9-04 | Tabelas que só crescem: `audit_events`, `asaas_webhook_log`, `notification_jobs`, `operational_deliveries` | Política de retenção (prazo decidido com jurídico) e partição mensal de `audit_events` | Teste da rotina de retenção |
| F9-05 | Cron de IA: 3 propostas por rodada com OCR de até 90 s cada | Medir; se houver fila, processar OCR em paralelo limitado ao worker de visão (concorrência 1 hoje) e separar parecer e OCR em rodadas | Métrica de fila estável |
| F9-06 | Listas que ainda usam `selectAllPages` com teto (44 usos) e exportações com 5.000 (`src/app/operador/relatorios/atendimentos/page.tsx`, `src/app/operador/vendas/exportar/route.ts`, `src/app/loja/vendas-pagas/exportar/route.ts`) | Trocar por RPC paginada ou exportação por streaming em lotes | Teste com volume acima do teto |
| F9-07 | Observabilidade só por logs e heartbeat | Duração, falhas e tamanho de fila por job; latência e erro do Asaas, WhatsApp, e-mail e IA; painel em `/operador/saude`; alerta por e-mail/WhatsApp quando passar do limite; monitor externo de disponibilidade dos três hosts | Alertas disparam em teste |
| F9-08 | Teste de carga inexistente | Roteiro com dados sintéticos: 3.000 lojas, 300 mil clientes, 1 milhão de parcelas; medir listas principais, fila, conciliação e crons; metas p95 < 1,5 s nas listas | Relatório em `docs/qa/carga.md` |
| F9-09 | Banco, app e worker na mesma VPS compartilhada | Critério de separação documentado (CPU/RAM sustentadas acima de 70% ou mais de 500 lojas ativas); plano de migração do banco para servidor próprio com réplica | Documento aprovado pelo usuário |

---

## 12. Fase 10 — Apps: PWA, Play Store e instalador

### 12.1 Estratégia recomendada

- **Android (Play Store):** empacotar o PWA com Trusted Web Activity (Bubblewrap/PWABuilder). É o caminho oficial do Google para PWA na Play Store, mantém um único código e não exige permissões nativas no app, já que câmera e push são do navegador. Capacitor só se surgir necessidade de recurso nativo que a web não ofereça.
- **Dois apps:** "CredMaisPay" (cliente, a partir de `/cliente`) e "CredMaisPay Lojas" (painel da loja, a partir de `/loja`). O operador continua só na web.
- **Windows (instalador):** pacote MSIX do painel da loja gerado pelo PWABuilder, assinado, para instalar nos computadores do balcão e, se desejado, publicar na Microsoft Store. A instalação pelo navegador (já existe `/instalar`) continua.
- **iOS:** fora do escopo agora; a App Store costuma recusar app que só envolve um site. Reavaliar depois.
- **Instalador do servidor:** script de provisionamento idempotente para recriar o ambiente completo (Supabase, app, worker, cron, backup) em outro servidor, usado em recuperação de desastre e em homologação (F11-03).

### 12.2 Tarefas

| ID | Tarefa | Detalhe |
| --- | --- | --- |
| F10-01 | Ícone maskable correto | `public/brand/app-icon-maskable.png` é idêntico ao `app-icon-512.png` (mesmo sha1): gerar versão com fundo sangrado e logo dentro de 80% |
| F10-02 | Manifestos completos | `src/app/manifest.ts:24-26` e o manifesto do cliente: `id`, `scope` por painel (`/loja`, `/cliente`), `screenshots` estreita e larga, `shortcuts` (Nova solicitação, Pagar parcela), `categories: ["finance","business"]`, `lang: "pt-BR"` |
| F10-03 | Offline nos painéis | `public/painel-sw.js` só trata push: acrescentar página offline como `cliente-sw.js:19-22`; registrar o service worker também quando o app é aberto pela TWA |
| F10-04 | Digital Asset Links | Rota `src/app/.well-known/assetlinks.json/route.ts` com o pacote e o fingerprint da chave de assinatura de cada app (a chave fica com o usuário; o Codex só prepara a rota lendo de variável de ambiente) |
| F10-05 | Projeto Android | Pasta `apps/android/cliente` e `apps/android/loja` com configuração do Bubblewrap (`twa-manifest.json`), notificações por delegação, nível de API alvo exigido pela Play Store na data do envio (conferir: os resultados de pesquisa citam API 36 a partir de 31/08/2026, ainda sem confirmação em fonte primária), sem permissões de contatos, armazenamento, localização ou chamadas |
| F10-06 | Requisitos da Play Store para crédito | Categoria Finanças; preencher a declaração de recursos financeiros no Play Console; o app do cliente se enquadra em empréstimo pessoal/financiamento. Exigências da política de serviços financeiros: divulgar no anúncio o custo efetivo anual máximo e os prazos mínimo e máximo; proibição de exigir quitação total em até 60 dias; proibição de acessar fotos e contatos; documentação de licença quando o país estiver na lista (conferir se o Brasil está, na seção "Personal loans" da política). Preparar política de privacidade, seção de segurança dos dados e textos do anúncio. **[DECISÃO D16]** regularidade do credor |
| F10-07 | MSIX do painel da loja | Gerar pelo PWABuilder, assinar com certificado da empresa, documentar instalação silenciosa para o balcão |
| F10-08 | Roteiro de testes em aparelho real | Login, aceite, selfie (câmera pela TWA), Pix, push, offline, atualização do app, em pelo menos 3 aparelhos Android reais (sem emulador neste PC) |

---

## 13. Fase 11 — Operação, backup e recuperação

| ID | Problema | Solução |
| --- | --- | --- |
| F11-01 | Backup diário existe com checksums (`deploy/backup.sh`), mas a cópia fora do servidor é opcional (`offsite=not_configured`, linha 83) (verificar se está ligada) | Cópia criptografada fora do servidor (destino e chave definidos pelo usuário), retenção 7 diários, 4 semanais, 12 mensais |
| F11-02 | Restauração nunca ensaiada (verificar) | Ensaio mensal de restauração em ambiente isolado com `deploy/backup-verify.py`, tempo medido e registrado |
| F11-03 | Sem instalador do servidor | Script idempotente de provisionamento do ambiente completo (§12.1) e runbook de recuperação de desastre com metas de RPO 24 h e RTO 4 h **[DECISÃO D17]** |
| F11-04 | Runbooks inexistentes | `docs/runbooks/`: Asaas fora do ar, WhatsApp desconectado, webhook parado, fila de boletos travada, banco cheio, certificado/Cloudflare, vazamento de credencial (rotação de cada segredo) |
| F11-05 | Atualização de dependências | Rotina mensal: `pnpm outdated`, `pnpm audit`, atualização com testes, registro no STATUS |
| F11-06 | Rotação de segredos | Lista de segredos com responsável e data da última rotação; rotação semestral documentada |

---

## 14. Fase 12 — Conformidade, jurídico e produto

Estas tarefas não são de código. O Codex prepara rascunhos e listas; a decisão é do usuário com advogado.

| ID | Tema | O que preparar |
| --- | --- | --- |
| F12-01 | **Regularidade do credor** **[DECISÃO D16]** | Quem concede o crédito (CredMaisPay/Ágil) precisa de enquadramento regulatório (por exemplo, Sociedade de Crédito Direto ou parceria com instituição autorizada). Pesquisa indicou que SCD exige autorização do Banco Central (Resolução CMN 5.050/2022), mas são fontes de mercado: confirmar com advogado. Bloqueia F10-06 |
| F12-02 | Contrato | Conferir CET, IOF e demais informações obrigatórias no modelo (`src/lib/contracts/template.ts`), e o desconto proporcional de juros na quitação antecipada |
| F12-03 | LGPD | Encarregado (DPO) nomeado e publicado; relatório de impacto para biometria e OCR (`docs/operacao-visao.md`); prazos de retenção por tipo de dado (pendentes no `PRODUCT.md`); registro das operações de tratamento |
| F12-04 | Biometria | Antes de considerar homologada: teste físico anti-fraude (foto impressa, tela, replay), calibração dos limiares e base legal validada |
| F12-05 | Negativação e protesto | **[DECISÃO D12]** contrato com birô, aviso prévio, baixa automática |
| F12-06 | Termos e privacidade | Atualizar termos da loja, do cliente e da API (uso aceitável, limites, responsabilidade pelos dados importados) |

---

## 15. Fase 13 — Homologação e entrega final

| ID | Tarefa | Pronto quando |
| --- | --- | --- |
| F13-01 | Matriz de testes por papel (dono de loja, funcionário, responsável de rede, analista, financeiro, cobrança, atendimento, auditor, admin, cliente, vendedor de rua) × cada tela e ação | Planilha `docs/qa/matriz-papeis.md` com resultado de cada célula |
| F13-02 | Testes ponta a ponta das jornadas: solicitação no balcão, ficha pelo link, decisão, venda, aceite com identidade, entrada, carnê, pagamento, atraso e régua, acordo, quitação, cancelamento, antecipação, contestação, importação, API e webhook | Roteiros em `tests/e2e/` passando no ambiente de homologação |
| F13-03 | Acessibilidade WCAG 2.2 AA: teclado, leitor de tela (NVDA), zoom 200%, contraste, em loja, operador e cliente | Relatório sem falha A/AA aberta |
| F13-04 | Navegadores e larguras: Chrome, Edge, Firefox, Safari iOS; 320, 360, 390, 768, 1280, 1440 px | Smoke passa em todas |
| F13-05 | Carga (F9-08) e teste de invasão (F2-18) | Relatórios aprovados |
| F13-06 | Lista de publicação: migrations conferidas, backup antes, aplicação com `psql -v ON_ERROR_STOP=1 --single-transaction`, imagem do mesmo commit, rollback, saúde | Lista preenchida na primeira publicação |
| F13-07 | Documentação final: `PRODUCT.md`, `AGENTS.md`, `docs/api/`, `docs/runbooks/`, guias de uso da loja e do cliente atualizados | Revisão do usuário |

---

## 15A. Fase 14 — Produto, implantação e negócio

### 15A.1 Liberação gradual de funções

Não existe hoje mecanismo para ligar uma função só para algumas lojas (nenhuma tabela de flags nem de módulos por loja).

| ID | Tarefa | Detalhe | Pronto quando |
| --- | --- | --- | --- |
| F14-01 | Tabela `feature_flags` (chave, descrição, estado `off`/`pilot`/`on`, criada por, atualizada em) e `feature_flag_stores` (flag, loja) com RLS (só operador admin grava; loja lê as próprias) | Helper `isEnabled(flag, storeId)` no servidor e `private.feature_enabled(flag)` no banco usando a unidade ativa. Cache curto (60 s) | Teste SQL de isolamento; teste Node do helper |
| F14-02 | Tela do operador "Funções em teste": ligar para lojas escolhidas, para todas ou desligar; histórico auditado | Mudança com reconfirmação (F2-06) | Tela e auditoria |
| F14-03 | Regra de uso | Toda função nova das fases 4 a 10 nasce atrás de uma flag em `pilot`. Só vai para `on` depois do critério de aceite do piloto (F14-08). Remover a flag e o código antigo 30 dias depois de `on` | Lista das flags ativas no STATUS |

### 15A.2 Métricas de uso do produto

Não existe medição de uso (nenhuma ferramenta de analytics nem tabela de eventos).

| ID | Tarefa | Detalhe |
| --- | --- | --- |
| F14-04 | Tabela `product_events` (evento, painel, loja, papel, momento, propriedades sem dado pessoal) com partição mensal e retenção de 13 meses | Nunca gravar CPF, nome, telefone, e-mail, valores individuais de cliente ou conteúdo de documento. Gravação no servidor (Server Actions e rotas), sem script de terceiros |
| F14-05 | Eventos mínimos | Solicitação: iniciada, etapa concluída (1 a 4), enviada, abandonada (rascunho sem envio em 24 h). Análise: entrou na fila, aberta, decidida (com tempo). Venda: concluída, link de aceite enviado, aceite feito (com tempo). Cliente: login, Pix gerado, Pix pago. Importação: iniciada, concluída, com erros. Erros de tela (`error.tsx`) por rota |
| F14-06 | Painel do dono "Uso do produto" | Funil da solicitação por etapa e por loja; tempo da fila até a decisão (p50 e p90); tempo da aprovação até o aceite; taxa de aceite; lojas sem venda em 14 dias; erros por tela; adoção de cada flag |
| F14-07 | Aviso no `PRODUCT.md` e na política de privacidade sobre a medição de uso, com finalidade de melhoria do serviço | — |

### 15A.3 Piloto com lojas reais

| ID | Tarefa | Detalhe |
| --- | --- | --- |
| F14-08 | Critério de aceite do piloto **[DECISÃO D18]** | Recomendação: 3 a 5 lojas (pelo menos uma ótica, uma loja de pneus e uma rede com filial), por 30 dias, com: zero erro de dinheiro (valor, baixa ou antecipação errados); zero vazamento entre lojas; 95% das solicitações decididas em até 30 min no horário de atendimento; 90% das antecipações creditadas em até 24 h; nenhum chamado crítico sem resposta em 4 h; nota de satisfação das lojas registrada |
| F14-09 | Roteiro do piloto | Lista de lojas, flags ligadas, canal de suporte dedicado (grupo de WhatsApp com responsável), reunião semanal, registro de problemas em `docs/qa/piloto.md`, decisão de ampliar ou corrigir ao fim de cada semana |
| F14-10 | Plano de volta atrás | Para cada flag do piloto: o que acontece com os dados se for desligada; instrução de rollback da imagem (`activate.sh` com a tag de rollback) |

### 15A.4 Treinamento e implantação de lojas novas

| ID | Tarefa | Detalhe |
| --- | --- | --- |
| F14-11 | Roteiro do primeiro dia | Do convite à primeira venda: acessar, cadastrar 2FA, conferir dados e Pix, importar clientes e produtos (F6), fazer uma solicitação de teste no ambiente de homologação, fazer a primeira solicitação real acompanhada. Versão em página do Guia de uso e em PDF |
| F14-12 | Vídeos curtos (até 2 min cada) | Nova solicitação; enviar documentos pelo celular; concluir venda e enviar link de aceite; acompanhar antecipações; importar planilha; usar a API (para técnicos). Roteiro escrito de cada vídeo em `docs/treinamento/`; a gravação é do usuário |
| F14-13 | Lista de credenciamento no operador | Já existe `store_onboarding` com itens (contrato, documentos, dados bancários, treinamento, material, visita — `src/app/actions/wave3.ts:83`). Acrescentar: 2FA ativa, Pix validado, primeira solicitação feita, primeira venda concluída; alerta para lojas paradas há 7 dias depois do credenciamento |
| F14-14 | Suporte | Prazos de resposta por gravidade (crítico 1 h, alto 4 h, normal 1 dia útil) na Central de Suporte; respostas prontas para as 20 dúvidas mais comuns; base de conhecimento ligada à ajuda de cada tela (`src/lib/support-knowledge.mjs` já existe) |

### 15A.5 Plano comercial da API

| ID | Tarefa | Detalhe |
| --- | --- | --- |
| F14-15 | Definir planos **[DECISÃO D19]** | Recomendação: importação por planilha e NF-e incluída para todas as lojas; API e webhooks incluídos com limite padrão (ex.: 600 requisições por minuto e 50 mil por dia por unidade); limite maior sob pedido, com valor definido pelo comercial. Conectores de ERP como serviço de implantação |
| F14-16 | Implementar limites por plano | Coluna de plano na chave de API (F6-10), limites lidos do plano, resposta `429` com `Retry-After`, uso mensal visível para a loja em "Integrações" |
| F14-17 | Termos de uso da API | Uso aceitável, limites, responsabilidade pelos dados enviados, suspensão por abuso, aviso de mudança de versão com 90 dias |

### 15A.6 Custos externos (estimativas para orçamento, confirmar cotação)

| Item | Para quê | Custo estimado |
| --- | --- | --- |
| Conta de desenvolvedor Google Play | Publicar os dois apps Android | Taxa única de US$ 25 |
| Publicação na Microsoft Store **ou** certificado de assinatura de código | Instalador Windows (MSIX) | Pela Microsoft Store a assinatura é feita pela loja; fora dela, certificado de assinatura de código com custo anual (conferir cotação) |
| Teste de invasão externo (F2-18) | Antes de abrir API e apps | Varia com o escopo; pedir 2 ou 3 cotações |
| Armazenamento do backup fora do servidor (F11-01) | Recuperação de desastre | Armazenamento de objetos cobrado por GB/mês; para o volume atual, valor baixo (conferir tamanho real do backup) |
| Emissor de nota fiscal de serviço (D6) | Nota da comissão e da mensalidade | Mensalidade do emissor ou cobrança por nota (conferir cotação) |
| Cloudflare Turnstile (D9) | Anti-robô na ficha e no login | Plano gratuito |
| Servidor do banco separado (F9-09) | Quando o volume exigir | Conforme o tamanho escolhido |
| Asaas, IA, consulta de crédito e WhatsApp | Já em uso | Acompanhar pelo P&L (F4-16) |

### 15A.7 Correção dos dados já em produção

As correções das fases 1 e 6 evitam o erro daqui para frente, mas não corrigem o que já foi gravado. Para cada caso, o Codex escreve a consulta de medição (somente leitura) e o script de correção em migration ou rotina separada. **Nada roda em produção sem o usuário ver o resultado da medição e aprovar a correção.** Sempre com backup antes e em transação única.

| ID | Caso | Medição | Correção proposta |
| --- | --- | --- | --- |
| F14-18 | Vendas com quitação ou Pix em lote bloqueados pelo carnê (F1-01) | Quantas vendas ativas têm parcela aberta com boleto Asaas | Nenhuma mudança de dado: a correção do código libera. Avisar os clientes que pediram quitação e não conseguiram (pedidos de atendimento do tipo quitação) |
| F14-19 | Operações Asaas `uncertain` sem `remote_id` (F1-02) | Quantas, desde quando, valor envolvido | Passar pela nova tela de conciliação, uma a uma, com consulta ao Asaas |
| F14-20 | Antecipações presas em `processing` (F1-03) | Quantas, lojas e valor | Conferir no Asaas e resolver pela nova ação, uma a uma |
| F14-21 | Comissões de rua marcadas como pagas antes do aceite ou da 1ª parcela (F1-04) | Quantas, vendedores e valor, separando vendas aceitas, não aceitas e canceladas | Decisão do usuário: manter, compensar em comissões futuras ou cobrar de volta. Registrar a decisão em auditoria |
| F14-22 | Mensalidades geradas para meses em que a loja estava inativa (F1-06) | Quantas, lojas, valor, pagas ou abertas | Abertas: cancelar com auditoria. Pagas: crédito na próxima mensalidade ou devolução (decisão do usuário) |
| F14-23 | Parcelas cobradas com multa por vencimento em fim de semana ou feriado (F1-05) | Quantos pagamentos com multa e juros feitos no primeiro dia útil depois de vencimento em dia não útil, e valor | Crédito ao cliente na próxima parcela ou devolução por Pix (decisão do usuário) |
| F14-24 | Aprovações vencidas ainda `approved` (F1-08) | Quantas | Rotina nova marca `expired` na primeira execução |
| F14-25 | Clientes com e-mail inventado `sem-email+...@cliente.invalid` (F6-05) | Quantos | Limpar o campo para nulo e confirmar que nenhum envio usa esse endereço |
| F14-26 | Parcelas e boletos de acordos com cobrança antiga paga depois do acordo (F1-07) | Pagamentos `installment_cancelled` em revisão | Resolver pela conciliação |
| F14-27 | Contrato e evidências | Depois de qualquer correção: nenhum contrato aceito muda de texto, versão ou hash | Teste SQL que compara os hashes antes e depois |

As consultas de medição ficam em `docs/release/remediacao-dados.md`, com os nomes reais de tabelas e colunas conferidos nas migrations.

### 15A.8 Estimativa de esforço por fase

Estimativa para **1 desenvolvedor experiente trabalhando com o Codex**, a partir do tamanho do código e da quantidade de tarefas. Não é medição. Somar 20% de folga para revisão e retrabalho.

| Fase | Semanas | Pode correr em paralelo com |
| --- | --- | --- |
| 0. Base e ramos | 1 a 2 | — (bloqueia tudo) |
| 1. Dinheiro e estados travados (sem homologação F1-13) | 2 a 3 | Fase 2 |
| 1. Homologação Asaas (F1-13) | 1 a 2 | depende do Asaas e de pagamentos reais |
| 2. Segurança | 2 a 3 | Fase 1 |
| 3. Risco e controles do dono | 2 a 3 | Fase 7 |
| 4. Financeiro (loja e dono) | 4 a 5 | Fase 5 |
| 5. Matriz e filiais | 2 a 3 | Fase 4 |
| 6. Importação, API e documentação | 5 a 6 | Fase 8 |
| 7. Design system, linguagem e navegação | 4 a 6 | Fases 3 a 6 (outra camada) |
| 8. Completar painéis | 4 a 5 | Fase 6 |
| 9. Escala e robustez | 2 a 3 | Fase 11 |
| 10. Apps e instalador | 2 a 3 | depois de D16 |
| 11. Operação, backup e recuperação | 1 a 2 | Fase 9 |
| 12. Conformidade (rascunhos) | 1 | qualquer uma |
| 13. Homologação final | 2 a 3 | — |
| 14. Produto, piloto, métricas e implantação | 2 a 3 + 4 de piloto | depois da Fase 2 |
| 15. Achados da segunda rodada (§15B) | 4 a 6 | Fases 4 a 8 (F15-09, F15-15 e F15-35 primeiro) |

Total sequencial: cerca de 45 a 60 semanas com 1 desenvolvedor. Com 2 desenvolvedores em trilhas separadas (trilha A: fases 1, 3, 4, 5, 9; trilha B: fases 2, 7, 6, 8, 10), cerca de 26 a 34 semanas. O piloto (4 semanas) começa assim que as fases 0, 1, 2 e 14.1 estiverem prontas, com as funções novas entrando nele aos poucos pelas flags.

## 15B. Fase 15 — Achados da segunda rodada de auditoria

Auditoria feita sobre o HEAD `13ab1341` (depois dos 30 commits que executaram grande parte das fases 0 a 3; ver `docs/prompts-entrega/STATUS.md`). Cobre o que a primeira rodada não leu a fundo: configurações do operador, mensagens e links, cadastro da loja, site e páginas legais, worker de visão, varredura completa de funções `security definer` e de Server Actions, e funções de dinheiro restantes. Os três itens marcados ★ foram reconferidos no código.

### 15B.1 Dinheiro

| ID | Sev. | Problema (evidência) | Solução | Pronto quando |
| --- | --- | --- | --- | --- |
| F15-01 | Alta | **Estorno e chargeback não desfazem a baixa.** `PAYMENT_REFUNDED`, `PARTIALLY_REFUNDED`, `REFUND_IN_PROGRESS`, `CHARGEBACK_REQUESTED` e `RECEIVED_IN_CASH_UNDONE` só geram item de revisão (`src/lib/bank/asaas-webhook.ts:50`, `record_asaas_payment_review` em `202611250267`); a parcela continua `paid`. `reverse_manual_payment` só aceita baixa manual (`src/lib/bank/payment-reversal.ts:13`) | Ação do financeiro "Reabrir parcela estornada" a partir do item de revisão: volta a parcela para aberta (ou parcialmente aberta no estorno parcial), recalcula a cobrança, registra auditoria e aprovação dupla (F3-03). Chargeback de cartão: estado "em disputa" até a decisão | Teste SQL e Node com estorno total, parcial e chargeback |
| F15-02 | Média | `PAYMENT_CHARGEBACK_DISPUTE` e `PAYMENT_AWAITING_CHARGEBACK_REVERSAL` caem em `done("observed")` sem registro (`src/app/api/webhooks/asaas/route.ts`) | Registrar e mostrar na conciliação | Teste do webhook |
| F15-03 | Média | ★ **Cancelar parcela avulsa não cancela no Asaas.** `cancelInstallment` (`src/app/actions/cancellations.ts:67-79`) chama a RPC direto, sem `cancelOpenCharge`; o boleto ou o débito do Pix Automático continua pagável | Mesmo padrão de `cancelSale` e do acordo (F1-07): reservar, cancelar e verificar no Asaas, depois a RPC | Teste Node com cancelamento remoto falhando |
| F15-04 | Média | **`cancel_sale` chamada direto pelo PostgREST pula o Asaas** (`202611220242_sale_cancellation_finance_permission.sql:2`): a conferência das cobranças abertas só existe no app (`src/lib/bank/sale-cancellation.ts:65`) | A RPC recusa quando há operação Asaas aberta não cancelada; o app continua fazendo o cancelamento remoto antes | Teste SQL |
| F15-05 | Média (verificar) | **Pix Automático não grava a cobrança na parcela.** `issueAutomaticInstallments` (`src/lib/bank/pix-automatic.ts:255-268`) não grava `installments.provider_charge_id`; se a autorização for cancelada, `carnet_installments_to_issue` volta a incluir a parcela (só exclui operação `creating/uncertain/rejected`). Risco de boleto travado ou cobrança dupla | Gravar o vínculo da cobrança na parcela; excluir parcelas com operação `created` ativa | Teste com autorização cancelada |
| F15-06 | Média | **Pix Automático sem lembrete e sem meio de pagar depois de débito recusado.** `schedule_overdue_reminders` exige `boleto_url is not null` (`202611010023_agreement_reminders.sql:50`) | Quando o débito automático falhar, gerar Pix avulso (ou boleto) e agendar os lembretes normais | Teste do fluxo de débito recusado |
| F15-07 | Baixa (verificar) | Valor da autorização fixo em `sale.installment_cents`, mas a instrução usa `item.amount_cents` (`pix-automatic.ts:82,264`); com a divisão de centavos, a última parcela difere | Autorização com valor máximo igual à maior parcela | Teste |
| F15-08 | Baixa | Contagem de dias úteis do Pix Automático ignora feriados (`pix-automatic.ts:193-201`) | Usar a mesma tabela de feriados de F1-05 | Teste com feriado na sexta |
| F15-09 | Alta | ★ **Multa e juros de contratos antigos mudam quando o operador muda a configuração.** `private.late_charges_cents` (última definição em `202611260297_collection_business_days.sql`) lê `late_fee_bps` e `late_interest_monthly_bps` de `platform_settings`; o boleto também (`src/lib/bank/boleto-charge.ts:30`). O contrato imprime o percentual da época. A tela de cobrança diz "vale para as baixas daqui em diante" (`src/app/operador/configuracoes/cobranca/page.tsx:18`), o que não é verdade | Gravar multa e juros na venda no aceite (com migração que preenche as vendas existentes com o valor impresso em cada contrato aceito); cálculo, boleto, acordo, quitação e baixa manual passam a ler da venda | Teste SQL: mudar a configuração não altera a multa de venda já aceita |
| F15-10 | Info | Mensalidade atrasada nunca bloqueia a loja; só a adesão (`private.store_is_blocked`, `202611010029:48`). Primeira mensalidade e adesão vencem no mesmo dia (`generate_monthly_fees`, `202611170201:257`) | Confirmar com o usuário se é intencional (`PRODUCT.md` fala só da adesão) **[DECISÃO D21]** | — |

### 15B.2 Segurança e permissões

| ID | Sev. | Problema (evidência) | Solução |
| --- | --- | --- | --- |
| F15-11 | Média | **Exportações do operador sem conferência de papel.** 9 rotas conferem só `role === "operator"`: `operador/{vendas,repasses,relatorios,painel,conciliacao,auditoria}/exportar`, `exportar-lojas`, `cobranca/carta`, `lgpd/exportar`. Um analista exporta antecipações, vendas e o JSON de LGPD de um CPF | Financeiro e admin nas exportações financeiras; admin (ou auditor, F3-05) na LGPD e na auditoria; teste por papel |
| F15-12 | Baixa | `public_store_visit(text,text)` (`202611010046_wave3_improvements.sql:20`), pública por desenho, aceita `source` arbitrário de até 40 caracteres e infla a métrica de visitas | Lista fechada de valores de `source` e limite por IP |
| F15-13 | Baixa | A lista de funções liberadas ao `anon` na `202611260306_rpc_anonymous_privileges.sql:8-10` inclui `case_followup_aftersales(...)` e `case_followup_history(...)`, que são de operador (conferem `is_operator`) | Retirar da lista pública |
| F15-14 | Alta | **Chave Pix do cadastro da loja sem conferência de titularidade.** Vale qualquer chave com formato válido e é gravada automaticamente na aprovação (`src/lib/store/registration.ts:109-120`, `src/app/actions/store-signup.ts:339-345`). A antecipação pode ir para conta de terceiro. O F4-04 cobre só a troca | No cadastro, aceitar só chave CNPJ (ou CPF do dono, para MEI); outros tipos exigem conferência do titular no Asaas antes de ativar as antecipações |

Resultado da varredura (para registro): 798 funções `security definer`, todas com `search_path` fixo; 430 executáveis por `authenticated`; nenhuma grava sem conferir quem chama, exceto `public_store_visit` (F15-12). 350 Server Actions e 85 rotas: todas autenticam; os 24 usos da chave secreta conferem o acesso antes; `membership.store_id` nas actions já é a unidade ativa (`src/lib/auth/access.ts:47-73`).

### 15B.3 Mensagens e cobrança

| ID | Sev. | Problema (evidência) | Solução |
| --- | --- | --- | --- |
| F15-15 | Alta | ★ **Cobranças automáticas podem sair de madrugada.** `claim_due_notification_jobs` (`202611060124_delivery_completion.sql`) filtra só por `scheduled_on <= hoje`; o cron roda a cada minuto. Push e envio manual já respeitam 8h–20h (`src/lib/push/send.ts:151-154`, `src/app/actions/collection-send.ts:38-39`); lembretes de contrato (`claim_contract_deliveries`) também não | Janela 8h–20h (horário de Brasília) nas duas funções de reserva; domingos e feriados sem cobrança **[DECISÃO D22]** |
| F15-16 | Alta | **Respostas do cliente se perdem.** Os textos pedem "responda esta mensagem" (`src/lib/messages/templates.ts:61,65,73`), mas não há entrada de mensagens do WhatsApp (só webhooks `asaas` e `auth-sms`); o e-mail pede "responda" e o rodapé diz "não responda" (`src/lib/email/layout.ts:62`), sem `Reply-To` | Curto prazo: trocar por "fale com a CredMaisPay em {{contato}}". Depois: webhook de entrada da Evolution API ligando a resposta ao atendimento do cliente |
| F15-17 | Média | Cobrança sem identificação do credor (razão social, CNPJ, SAC) e sem forma de o cliente parar de receber (opt-out só pelo operador, `src/app/actions/wave2.ts:130-135`) | `{{credor}}` e `{{cnpj}}` a partir de `beneficiary_*`; rodapé com SAC; "para não receber, responda SAIR" (com F15-16) ou link de preferências no app |
| F15-18 | Média | "Último aviso antes da cobrança" a partir do 3º lembrete, repetido várias vezes (`templates.ts:18,68`) | Texto neutro ("parcela em atraso desde…"), sem urgência falsa nem ameaça |
| F15-19 | Média | Modelos podem ser salvos sem `{{link}}`, `{{valor}}` ou `{{protocolo}}` (o banco só valida tamanho, `202611010033_…verify.sql:55-56`); o e-mail padrão não tem `{{link}}` (`templates.ts:45`) | Exigir as variáveis obrigatórias ao salvar ou anexar o link sempre |
| F15-20 | Média | Push da loja abre `/loja/repasses` sem a unidade (`send.ts:126,138`); com várias unidades, pode abrir na unidade errada (verificar) | Link com a unidade e troca da unidade ativa ao abrir |
| F15-21 | Baixa | Validade de 7 dias do link de Pix só aparece no e-mail; boas-vindas com chave de idempotência `Date.now()` (`src/lib/messages/welcome.ts:33`); reajuste da lista de lembretes troca o texto da etapa (`src/app/api/cron/notificacoes/route.ts:60-65`) | Mesma frase no WhatsApp; chave fixa por venda e canal; gravar a etapa no job |

### 15B.4 Configurações do operador

| ID | Sev. | Problema (evidência) | Solução |
| --- | --- | --- | --- |
| F15-22 | Média | Sem cálculo de CET nem teto de custo total: acréscimo de 0 a 100% por parcela (`src/app/actions/applications.ts:540`), até 48 parcelas (`202611040070_installment_limits.sql:61`) | CET mensal e anual na prévia das taxas, na decisão, na proposta e no contrato; teto configurável que bloqueia o salvamento; ligar a F12-01/F12-02 |
| F15-23 | Média | Mudar mensalidade, adesão ou comissão afeta todas as lojas sem aviso (`src/app/actions/fees.ts:84-99`) | Data de vigência futura obrigatória e comunicado automático às lojas |
| F15-24 | Média | "Restaurar padrão" põe mensalidade de R$ 99,90, mas o valor atual é R$ 129,00 (`configuracoes/tarifas/page.tsx` × `202611170209_platform_monthly_fee_129.sql:2`) | Padrão lido de uma constante única |
| F15-25 | Média | Laudo de bureau reaproveitável por até 365 dias (`202611050103_bureau_settings_atomic.sql:11`) | Teto de 90 dias e data do laudo visível na decisão |
| F15-26 | Média | Modelo de contrato só valida tamanho (`src/app/actions/contracts.ts:19-21`) | Recusar sem os campos obrigatórios (valor total, parcelas, multa, juros, CET, credor); mostrar a diferença para a versão anterior antes de salvar |
| F15-27 | Baixa | Histórico de configurações só lê `security_events`, 30 itens, sem filtro (`configuracoes/historico/page.tsx:15,19`) | Unir com `audit_events` e paginar |
| F15-28 | Baixa | `set_auto_approval` sem limites no banco (`202611030057_ai_review_auto_approval.sql:321-339`) | Mesmos limites do TS no banco |

### 15B.5 Cadastro e primeiros passos da loja

| ID | Sev. | Problema (evidência) | Solução |
| --- | --- | --- | --- |
| F15-29 | Média | Sem contrato de credenciamento da loja versionado (só checkbox para `/termos`, `src/components/store-registration-form.tsx:308`); tarifas não aparecem antes do envio | Termo da loja com versão, hash, IP e data, como o do cliente; resumo de comissão, mensalidade e adesão na tela |
| F15-30 | Média | Checklist de credenciamento só visível ao operador e sem efeito na ativação (`202611010046_wave3_improvements.sql:145`) | Status visível para a loja; bloquear vendas sem conta de recebimento conferida (liga com F14-13) |
| F15-31 | Média | "Primeiros passos" sem conta de recebimento, 2FA, equipe e link da ficha (`src/app/loja/page.tsx:178-183`) | Acrescentar, com a conta de recebimento como 1º passo |
| F15-32 | Média | Aprovação parcial (chave Pix ou convite falham, `store-signup.ts:331-364`) sem reenvio visível; loja aprovada não recebe e-mail com próximos passos | Botão "reenviar convite" na ficha da loja e e-mail "loja aprovada" com o roteiro do primeiro dia (F14-11) |
| F15-33 | Média | Convite vencido manda o dono "pedir ao responsável" (`src/app/entrar/page.tsx:7`) | Contato da CredMaisPay ou reenvio pelo próprio e-mail com limite |
| F15-34 | Baixa | E-mail de convite diz "cada loja ou filial tem o seu próprio login", contra `PRODUCT.md:36`; rodapé fala de boletos (`public/email-templates/invite.html`); e-mail de recusa sem `await` (`store-signup.ts:378`) | Corrigir textos; `await` com registro de falha |

### 15B.6 Site público e páginas legais

| ID | Sev. | Problema (evidência) | Solução |
| --- | --- | --- | --- |
| F15-35 | Alta | ★ **O site público é derivado do HTML do Banco Inter.** `scripts/build-site-crediario.py:1-20` remove scripts, fonte e imagens do Inter de uma cópia da página deles. Risco de direito autoral e de marca | Reescrever `/crediario-digital` como página própria (componentes do projeto), com conteúdo e layout originais; apagar a cópia e o script |
| F15-36 | Alta | Simulador público sem taxa, CET nem IOF (`src/components/simulator-widget.tsx:28-32`) | Mostrar taxa e CET mensal e anual (liga com F15-22) |
| F15-37 | Alta | Política de privacidade diz que a IA aprova casos simples automaticamente (`src/app/privacidade/page.tsx:15-17`), contra o `PRODUCT.md`, e omite biometria (art. 11 da LGPD) e consulta a bureau | Reescrever: decisão humana, aprovação automática só por regra do administrador, biometria, bureau, fornecedores (Asaas, Anthropic/OpenAI, Resend, Evolution/WhatsApp, Cloudflare), transferência internacional, base legal por finalidade, cookies, retenção, direitos e contato do encarregado (F12-03) |
| F15-38 | Média | Controlador aparece só como "CredMaisPay" se a RPC falhar (`src/components/legal-page.tsx:6-30`) | Texto fixo de reserva com razão social, CNPJ e endereço |
| F15-39 | Média | Site anuncia "até 24x", mas o padrão é 12 e o simulador vai de 3x a 12x | Alinhar ao valor configurado |
| F15-40 | Média | Rodapé do site sem CNPJ, endereço, SAC, ouvidoria e aviso de CET | Incluir |
| F15-41 | Baixa | Sem `robots`/`sitemap` e `metadataBase` (`src/app/layout.tsx:15-19`); `/demo` sem `noindex`; banner de cookies morto | Corrigir |

### 15B.7 Worker de visão

| ID | Sev. | Problema (evidência) | Solução |
| --- | --- | --- | --- |
| F15-42 | Média | Analista vê só a verificação mais recente (`src/components/operator/capacity-card.tsx:57`, `.limit(1)`): a loja pode gerar links até obter "verificado" e o "falhou" anterior some | Histórico de verificações da solicitação, com número de tentativas |
| F15-43 | Média | Erros de configuração do worker (401, 404, 411) viram `inconclusive` e gastam o link (`src/lib/vision/client.ts:34`, `src/app/api/identidade/[token]/route.ts:128`) | Tratar como "indisponível" e não consumir o link |
| F15-44 | Média | Resultado parcial do OCR (`timed_out`) documentado mas nunca devolvido (rota responde 504, `services/vision/app.py:141`, `engines.py:123`) | Corrigir a rota ou a documentação |
| F15-45 | Baixa | Limiares fixos sem versão no resultado (`services/vision/decision.py:8-17,71-72`); documentação desatualizada (`limits.py:4`) | Gravar `thresholds_version`; separar alerta de anti-fraude de falha de comparação; atualizar `docs/operacao-visao.md` |

Pontos bons confirmados: pesos dos modelos fixados por SHA-256 e com licença comercial, nada gravado em disco ou log, imagens grandes recusadas antes de decodificar, "inconclusivo" nunca vira aprovação.

### 15B.8 Correção de dados ligada a esta fase

Acrescentar à §15A.7: F15-01 (parcelas pagas com estorno), F15-09 (vendas aceitas cuja multa e juros atuais diferem do contrato), F15-14 (lojas ativas com chave Pix que não é do próprio CNPJ/CPF). As consultas estão em `docs/release/remediacao-dados.md`.

## 15C. Fase 16 — Contratos e aceite das lojas

O [prompt dos contratos](PROMPT-CODEX-CONTRATOS.md) define os 13 documentos, suas fontes no código e as tarefas F16-01 a F16-14 de aceite eletrônico versionado. O [índice de credenciamento](contratos/lojas/00-README.md) registra a origem dos dados e o que depende da D16. As minutas do modelo anterior estão em [arquivo-modelo-antigo](contratos/arquivo-modelo-antigo/README.md).

## 15D. Fase 17 — Backend e deploy

Definição oficial em `docs/arquitetura/backend-e-deploy.md`: onde cada tipo de código fica, padrão de rotina e de efeito externo, ambientes, ramos (`main` como verdade, release por tag), portão local, regras de migration (expandir, migrar, contrair), procedimento de release em 17 passos, rollback, janela e segredos. Tarefas F17-01 a F17-10 (colocar `main` em dia, versionar `verify-candidate.sh` e `activate.sh`, registro de migrations no banco, script de aplicação, pausa das rotinas, registro de releases, decisão D23, atualização do `AGENTS.md`, teste de compatibilidade de migration, monitor externo). F17-01 e F17-08 vêm antes de qualquer novo release.

## 16. Decisões que o usuário precisa tomar

Cada tarefa marcada **[DECISÃO Dn]** espera a resposta correspondente.

| ID | Pergunta | Recomendação |
| --- | --- | --- |
| D1 | Quando a comissão da equipe de rua fica liberada para pagamento e quando é estornada? | Após aceite do contrato e pagamento da 1ª parcela; estorno se a 1ª parcela atrasar mais de 30 dias |
| D2 | A verificação em duas etapas fica obrigatória para o responsável da loja? | Sim, para quem recebe antecipação ou administra equipe |
| D3 | O aceite pelo app pede código quando a sessão tem mais de 15 minutos? | Sim |
| D4 | Venda acima do limite do CPF: bloquear ou só alertar com justificativa? | Alertar com justificativa obrigatória; aprovação automática nunca passa do limite |
| D5 | Pontuação interna e Open Finance entram no plano? | Depois da homologação; só como sugestão |
| D6 | Emitir nota fiscal de serviço (comissão e mensalidade) pelo sistema? Qual emissor? | Sim, por emissor de NFS-e com API |
| D7 | Quais sistemas de gestão (ERP/PDV) as lojas usam? | Levantar com o comercial antes de F6-16 |
| D8 | Termos oficiais "Solicitação" e "Antecipação" em todos os painéis? | Sim |
| D9 | Usar desafio anti-robô (Cloudflare Turnstile) na ficha pública e no login do cliente? | Sim |
| D10 | Mural e Metas/ranking: mover para "Mais ferramentas" ou mudar o `PRODUCT.md`? | Mover para "Mais ferramentas" |
| D11 | Limite disponível para recompra sem reenviar documentos? | Sim, com decisão humana ou aprovação automática opcional |
| D12 | Negativação e protesto de inadimplentes? | Avaliar com advogado e birô |
| D13 | Cliente pode trocar o vencimento sozinho? Dentro de quais regras? | Uma vez por contrato, até 10 dias, com nova simulação |
| D14 | Encadear identidade e aceite numa sequência única? | Sim |
| D15 | Emitir boletos só para os próximos 45 dias em vez do carnê inteiro? | Sim, mantendo o carnê completo disponível em PDF |
| D16 | Qual é o enquadramento regulatório do credor (CredMaisPay/Ágil)? | Confirmar com advogado antes da Play Store |
| D17 | Metas de recuperação: perda máxima de dados (RPO) e tempo máximo fora do ar (RTO)? | RPO 24 h, RTO 4 h |
| D18 | Critério de aceite do piloto e quais lojas participam? | 3 a 5 lojas por 30 dias, com os critérios do F14-08 |
| D19 | A API é incluída para todas as lojas ou paga? Quais limites? | Incluída com limite padrão; limite maior sob pedido |
| D20 | Como tratar dados já gravados com erro (comissões pagas cedo, mensalidades a mais, multas de fim de semana)? | Decidir caso a caso depois de ver a medição (F14-18 a F14-27) |
| D21 | Mensalidade atrasada deve bloquear a loja, como a adesão? | Não bloquear vendas; avisar a partir de 7 dias e bloquear novas solicitações a partir de 30 dias |
| D22 | Cobranças automáticas em domingos e feriados? | Não; só de segunda a sábado, das 8h às 20h |

---

## 17. Ordem resumida

1. Fase 0 (base e ramos) — bloqueia tudo.
2. Fase 1 (dinheiro) e Fase 2 (segurança) — em paralelo, em arquivos diferentes.
3. Fase 3 (risco e controles do dono).
4. Fase 7 (design system e linguagem) — pode começar junto com a Fase 3, porque toca outra camada.
5. Fases 4, 5 e 6 (financeiro, filiais, importação e API).
6. Fase 8 (completar painéis).
7. Fase 9 (escala restante), Fase 11 (operação).
8. Fase 10 (apps), depois da D16.
9. Fases 12 e 13 (conformidade e homologação final).

Nenhuma fase remove funcionalidade. Mudança de regra de dinheiro, crédito ou cobrança nunca vai na mesma entrega que mudança de menu ou texto.

## Fontes externas consultadas

- [Google Play — Financial Services policy](https://support.google.com/googleplay/android-developer/answer/9876821?hl=en)
- [Google Play — Financial features declaration](https://support.google.com/googleplay/android-developer/answer/13849271?hl=en)
- [web.dev — Using a PWA in your Android app](https://web.dev/articles/using-a-pwa-in-your-android-app)
- [Microsoft — Publish a PWA to the Microsoft Store](https://learn.microsoft.com/microsoft-edge/progressive-web-apps-chromium/how-to/microsoft-store)
- [PWABuilder — PWAs no Play Store](https://blog.pwabuilder.com/posts/microsoft-and-google-team-up-to-make-pwas-better-in-the-play-store)
- [Mobiloud — publicação de PWA nas lojas](https://www.mobiloud.com/blog/publishing-pwa-app-store) (fonte de mercado: versão do Bubblewrap e nível de API não confirmados)
- [NDM Advogados — SCD](https://ndmadvogados.com.br/artigo/o-que-e-scd-sociedade-credito-direto/) e [Celcoin — IP, SCD e SCFI no varejo](https://celcoin.com.br/articles/diferencas-ip-scd-scfi-varejo/) (fontes de mercado: confirmar com advogado)
