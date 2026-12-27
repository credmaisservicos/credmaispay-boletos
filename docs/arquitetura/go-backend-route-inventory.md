# Inventario inicial do backend Go

Data da extracao: 2026-12-26. Origem: `origin/main` no commit base desta branch.

Este indice foi gerado por leitura estatica. Ele registra os Route Handlers em `src/app/api` e os modulos de Server Actions em `src/app/actions`; nao prova, sozinho, o contrato efetivo de autenticacao, RLS ou efeitos colaterais. Antes de migrar cada fatia, conferir chamadores, helpers, SQL/RPC, idempotencia e testes.

## Route Handlers

Encontrados 66 arquivos `route.ts` em `src/app/api`. As colunas de sinais sao heuristicas do proprio arquivo; guards e operacoes podem estar em imports.

| Path | Metodos | Sinais de auth no arquivo | Tabelas/RPC diretos | Integracao/sinal externo |
|---|---|---|---|---|
| `/api/cliente/aceite/identidade` | GET (Go condicional; fallback Next), POST (Next) | cookie de sessão customizada do cliente | rpc:customer_contract_face_capture_info; submit_customer_contract_face_capture permanece no Next | bucket privado de captura permanece no Next |
| `/api/cliente/aceite` | POST | helper/import ou publico | sale-contracts; rpc:customer_accept_contract_with_evidence,customer_contract | storage |
| `/api/cliente/anexo/[id]` | GET (Go condicional; fallback Next) | cookie de sessão customizada do cliente | rpc:customer_attachment_access | Storage privado `customer-attachments` |
| `/api/cliente/anexo` | POST (Go condicional; Next quando Go não está configurado) | cookie customizado encaminhado como Bearer | rpc:register_customer_attachment_version (preflight e registro) | Storage privado `customer-attachments` |
| `/api/cliente/biometria/registro` | GET, POST | helper/import ou publico | helper/import | ver fluxo |
| `/api/cliente/biometria` | GET, POST | helper/import ou publico | rpc:passkey_login,passkey_login_challenge,passkey_lookup | ver fluxo |
| `/api/cliente/cadastro` | POST | helper/import ou publico | rpc:confirm_customer_registration,start_customer_registration_with_document | ver fluxo |
| `/api/cliente/calendario` | GET (Go condicional; fallback Next) | cookie de sessão customizada do cliente | rpc:customer_overview | ICS `no-store` |
| `/api/cliente/codigo` | POST | helper/import ou publico | rpc:customer_login_contacts,start_customer_login | ver fluxo |
| `/api/cliente/contrato/[saleId]` | GET (Go condicional; fallback Next) | cookie de sessão customizada do cliente | rpc:customer_contract,audit_customer_contract_access | Storage privado `sale-contracts` |
| `/api/cliente/documento` | GET | helper/import ou publico | helper/import | ver fluxo |
| `/api/cliente/entrar` | POST | helper/import ou publico | rpc:customer_login_contacts,verify_customer_login | ver fluxo |
| `/api/cliente/link` | POST | helper/import ou publico | rpc:customer_login_contacts,start_customer_login_link,verify_customer_login_link | ver fluxo |
| `/api/cliente/meus-dados` | GET (Go condicional; fallback Next) | cookie de sessão customizada do cliente | rpc:customer_self_export | JSON anexado `no-store` |
| `/api/cliente/pedido` | POST | helper/import ou publico | helper/import | ver fluxo |
| `/api/cliente/pix` | POST | helper/import ou publico | helper/import | asaas |
| `/api/cliente/pix-lote` | POST | helper/import ou publico | helper/import | ver fluxo |
| `/api/cliente/quitacao` | POST | helper/import ou publico | helper/import | ver fluxo |
| `/api/cliente/sair` | POST (Go condicional; fallback Next) | cookie de sessão customizada do cliente | rpc:customer_logout; end_customer_registration permanece no Next | cookies apagados pelo Next |
| `/api/consultas/[id]/pdf` | GET | getAccessContext | bureau_consultations | ver fluxo |
| `/api/contratos/[saleId]` | GET | getAccessContext | rpc:read_audited_sale_contract | ver fluxo |
| `/api/contratos/aceite` | POST | helper/import ou publico | sale-contracts; rpc:portal_contract | storage |
| `/api/contratos-loja/[id]` | GET | getAccessContext | rpc:store_terms_evidence_for_pdf | ver fluxo |
| `/api/cron/analise-ia` | POST | helper/import ou publico | application_ai_reviews,application_documents,audit_events; rpc:ai_review_identity,ai_review_input,ai_review_queue,auto_approve_application | storage, queue |
| `/api/cron/asaas-webhooks` | POST | helper/import ou publico | rpc:claim_asaas_webhooks,finish_asaas_webhook,record_heartbeat | asaas, webhook |
| `/api/cron/boletos` | POST | helper/import ou publico | rpc:record_heartbeat | asaas |
| `/api/cron/bureau` | POST | helper/import ou publico | bureau_consultations; rpc:record_heartbeat | queue |
| `/api/cron/importacoes` | POST | helper/import ou publico | rpc:process_store_bulk_import_batch,record_heartbeat | ver fluxo |
| `/api/cron/notificacoes` | POST | helper/import ou publico | application-chat,application-documents,customer-attachments,message_templates,store_fees,...; rpc:cancel_due_channel_jobs,claim_contract_deliveries,claim_due_notification_jobs,claim_operator_alerts | asaas, storage, queue |
| `/api/cron/pausa` | POST | helper/import ou publico | rpc:record_heartbeat | ver fluxo |
| `/api/cron/pix-automatico` | POST | helper/import ou publico | rpc:record_heartbeat | ver fluxo |
| `/api/cron/repasses` | POST | helper/import ou publico | platform_settings; rpc:claim_automatic_store_advances,claim_store_payout_batches,claim_store_payouts,finish_store_payout | asaas, webhook |
| `/api/cron/resumos` | POST | helper/import ou publico | rpc:claim_monthly_report_batch,record_heartbeat,store_month_summary | queue |
| `/api/cron/retencao` | POST | helper/import ou publico | rpc:capture_operator_portfolio_months,capture_product_draft_abandonments,capture_store_portfolio_months,maintain_product_event_partitions | ver fluxo |
| `/api/cron/saude` | POST | helper/import ou publico | asaas_webhook_log,system_heartbeat_failures,system_heartbeats,user_memberships; rpc:operator_alert_phones,record_heartbeat,refresh_customer_similarity_signals,system_health | asaas, webhook, storage, queue |
| `/api/cron/webhooks-lojas` | POST | helper/import ou publico | rpc:claim_store_webhooks,enqueue_overdue_store_webhooks,finish_store_webhook,record_heartbeat | webhook, queue |
| `/api/documentos/[id]` | GET (Go condicional; fallback Next) | role operator com crédito, store_admin ou store_staff + JWT Supabase | application_documents; rpc:audit_document_access | Storage privado `application-documents`, assinatura curta; respeita retenção e oculta prescription |
| `/api/enviar/[token]` | POST | helper/import ou publico | application-documents; rpc:register_upload_session_file,upload_session_info | storage |
| `/api/ficha/[slug]` | POST | helper/import ou publico | rpc:record_referral,set_pre_application_extras,submit_pre_application | ver fluxo |
| `/api/identidade/[token]` | POST | helper/import ou publico | application_identity_artifacts,audit_events; rpc:claim_identity_capture,finish_identity_capture,identity_capture_info,release_identity_capture | storage |
| `/api/identidade/contrato/[token]` | POST | helper/import ou publico | rpc:contract_identity_portal_state,submit_contract_identity_capture | storage |
| `/api/loja/home-insights` | GET (Go condicional; fallback Next) | requireStore + x-active-store do servidor | rpc:store_benchmarks,store_customer_list,store_repurchase_candidates | resposta sem detalhes de cliente |
| `/api/operador/anexo/[id]` | GET (Go condicional; fallback Next) | getAccessContext, JWT Supabase e gate SQL operador | rpc:operator_customer_attachment_access | Storage privado `customer-attachments` |
| `/api/operador/atendimentos/anexo` | POST (Go implementado; fallback Next ativo) | operator_attachment_access_allowed + RLS | customer_requests; rpc:register_operator_request_attachment | Storage privado; audita; remove objeto em falha |
| `/api/operador/auditoria/documento/[id]` | GET (Go condicional; fallback Next) | operatorFunction auditor + JWT Supabase | rpc:authorize_operator_function_audit_document | Storage privado `application-documents` |
| `/api/operador/cadastros/[id]/cartao-cnpj` | GET (Go condicional; fallback Next) | operator admin + JWT Supabase | rpc:audit_store_signup_document_access | Storage privado `store-registration-documents` |
| `/api/operador/identidade/[id]/[artifact]` | GET (Go condicional; fallback Next) | operador credit + JWT Supabase | rpc:open_contract_identity_review_artifact (revalida permissão e audita) | Storage privado `contract-identity`, download forçado |
| `/api/operador/identidade-aplicacao/[id]` | GET | getAccessContext | application_identity_artifacts,audit_events,identity-evidence | storage |
| `/api/operador/lojas/poderes/[id]` | GET (Go condicional; fallback Next) | operador admin + JWT Supabase | rpc:access_store_terms_representation (revalida `operator_can('admin')` e audita) | Storage privado `store-terms-representation`, download forçado |
| `/api/ready` | GET (Go condicional; fallback Supabase) | pública | ping PostgreSQL / stores | readiness `no-store` |
| `/api/solicitacoes/anexo/[id]` | GET | getAccessContext | application-chat,application_message_attachments,audit_events | storage |
| `/api/solicitacoes/anexo` | POST | getAccessContext | applications; rpc:post_application_attachment | ver fluxo |
| `/api/suporte/anexo/[id]` | GET | getAccessContext | audit_events,support-attachments,support_attachments | storage |
| `/api/suporte/anexo` | POST | getAccessContext | helper/import | ver fluxo |
| `/api/v1/antecipacoes` | GET | helper/import ou publico | helper/import | ver fluxo |
| `/api/v1/catalogo` | GET | helper/import ou publico | helper/import | ver fluxo |
| `/api/v1/clientes/[cpf]` | GET (Go condicional) | helper/import ou publico | rpc:lookup_store_api_resource | ver fluxo |
| `/api/v1/clientes` | GET, POST (Go condicional) | helper/import ou publico | helper/import; rpc:import_store_api_customers via wrapper Go | ver fluxo |
| `/api/v1/openapi.json` | GET | helper/import ou publico | helper/import | ver fluxo |
| `/api/v1/parcelas` | GET | helper/import ou publico | helper/import | ver fluxo |
| `/api/v1/produtos` | GET e POST (Go condicional) | helper/import ou publico | rpc:read_store_api_product; rpc:import_store_api_products | ver fluxo |
| `/api/v1/solicitacoes/[protocolo]` | GET (Go condicional) | helper/import ou publico | rpc:lookup_store_api_resource | ver fluxo |
| `/api/v1/vendas` | GET | helper/import ou publico | helper/import | ver fluxo |
| `/api/webhooks/asaas` | POST | helper/import ou publico | asaas_webhook_log; rpc:enqueue_asaas_webhook | asaas, webhook, queue |
| `/api/webhooks/auth-sms` | POST | helper/import ou publico | rpc:mfa_message_target | ver fluxo |
| `/api/webhooks/evolution` | POST | helper/import ou publico | rpc:process_evolution_collection_reply | ver fluxo |

## Server Actions

Encontrados 106 modulos `.ts` diretamente em `src/app/actions`. Esta lista e por modulo; cada exportacao precisa ser mapeada para chamadores e RPCs antes da migracao.

Fatia migrada em `feature/go-backend-domain-24`: `markAllNotificationsRead` em `src/app/actions/notifications.ts` encaminha condicionalmente `POST /api/actions/notifications/read-all` ao Go; Next mantem autorizacao de entrada, estado dos filtros/paginacao, revalidacao e fallback.

Fatia migrada em `feature/go-backend-domain-25`: `manageNotifications` encaminha condicionalmente `POST /api/actions/notifications/manage-selection` ao Go, preservando validacao dos IDs, operacao, filtros/paginacao, revalidacao e fallback. Go confere papel ativo, MFA, termos, encaminha a unidade ativa e chama `manage_own_notifications`, que continua validando a propriedade e aplicando `read`, `unread`, `archive` ou `restore` atomicamente. O rollout permanece desligado ate `GO_BACKEND_INTERNAL_URL` estar configurado.

Fatia migrada em `feature/go-backend-domain-26`: `saveReportPreset` e `manageReportPreset` encaminham `save`, `rename`, `duplicate` e `delete` para `POST /api/actions/operator/report-presets`. Next conserva o gate de membership operador, a validação de `ReportDefinition`, os destinos de sucesso/erro e o fallback RPC quando a chamada Go ainda não começou. Go usa a sessão Supabase e chama `manage_report_preset`; o banco continua validando `private.is_operator()`, ownership, limite de 100 modelos e escrita serializada. Falha de transporte depois do envio não repete `save` ou `duplicate`, pois a confirmação pode ter se perdido após o commit. O rollout continua desligado até `GO_BACKEND_INTERNAL_URL` estar configurado.

Fatia migrada em `feature/go-backend-domain-27`: `manageCustomerActivity` encaminha `read`, `unread`, `archive` e `restore` para `POST /api/actions/customer/manage-activity`. O token opaco do cookie segue somente no Bearer interno; Go chama `customer_manage_activity` sob `SET LOCAL ROLE authenticated`, e a RPC preserva a validação da sessão, vínculo CPF/evento, timestamp e upsert idempotente. Next mantém o redirect, filtros, revalidação e fallback à RPC em indisponibilidade; sem `GO_BACKEND_INTERNAL_URL`, o caminho atual continua ativo.

Fatia migrada em `feature/go-backend-domain-28`: a página `/cliente/avisos` pode carregar avisos, anúncios e preferências por `POST /api/actions/customer/activity-feed`. Go chama as três RPCs token-scoped existentes em uma transação como `authenticated`; o token do cookie segue somente no Bearer interno. Se Go estiver indisponível ou a resposta for incompatível, Next volta às três RPCs independentes para manter seus estados parciais. Nenhuma migration, grant ou configuração de tráfego foi alterada.

Fatia migrada em `feature/go-backend-domain-29`: `revokeSession` pode chamar `POST /api/actions/customer/revoke-session`; a RPC `customer_session_revoke` continua verificando o token e a titularidade da sessão. Next conserva a validação de UUID, a limpeza dos cookies quando a sessão atual termina, o redirect e o fallback seguro após indisponibilidade do Go. Nenhuma migration, grant ou configuração de tráfego foi alterada.

Fatia migrada em `feature/go-backend-domain-30`: a página `/cliente/seguranca` pode ler aparelhos conectados por `POST /api/actions/customer/session-list`. Go chama `customer_sessions_list` sob `SET LOCAL ROLE authenticated`; a RPC existente mantém a validação do token e retorna somente sessões ativas do mesmo CPF. Next conserva a lista e usa a RPC atual como fallback. Nenhuma migration, grant ou configuração de tráfego foi alterada.

- `src/app/actions/access-review.ts`
- `src/app/actions/account-security.ts`
- `src/app/actions/admin-management.ts`
- `src/app/actions/advance-batch.ts`
- `src/app/actions/agreements.ts`
- `src/app/actions/application-detail.ts`
- `src/app/actions/application-management.ts`
- `src/app/actions/applications.ts`
- `src/app/actions/asaas.ts`
- `src/app/actions/auth.ts`
- `src/app/actions/branch-team.ts`
- `src/app/actions/bulk-import.ts`
- `src/app/actions/bulk-product-prices.ts`
- `src/app/actions/bureau.ts`
- `src/app/actions/cancellations.ts`
- `src/app/actions/capacity.ts`
- `src/app/actions/case-followup.ts`
- `src/app/actions/cash-register.ts`
- `src/app/actions/catalog-management.ts`
- `src/app/actions/collection-send.ts`
- `src/app/actions/compliance.ts`
- `src/app/actions/contracts.ts`
- `src/app/actions/credit-lists.ts`
- `src/app/actions/credit-queue.ts`
- `src/app/actions/customer-contacts.ts`
- `src/app/actions/customer-duplicate-review.ts`
- `src/app/actions/customer-field-modules.ts`
- `src/app/actions/customer-management.ts`
- `src/app/actions/customer-network-transfer.ts`
- `src/app/actions/customer-requests.ts`
- `src/app/actions/delivery-recovery.ts`
- `src/app/actions/demo.ts`
- `src/app/actions/document-retention.ts`
- `src/app/actions/feature-flags.ts`
- `src/app/actions/fees.ts`
- `src/app/actions/field.ts`
- `src/app/actions/financial-management.ts`
- `src/app/actions/flow.ts`
- `src/app/actions/growth.ts`
- `src/app/actions/identity.ts`
- `src/app/actions/import-column-models.ts`
- `src/app/actions/improvements.ts`
- `src/app/actions/inbox.ts`
- `src/app/actions/materials.ts`
- `src/app/actions/message-test.ts`
- `src/app/actions/network-catalog.ts`
- `src/app/actions/network-contacts.ts`
- `src/app/actions/network-notices.ts`
- `src/app/actions/network-settings.ts`
- `src/app/actions/network-stock.ts`
- `src/app/actions/network-team.ts`
- `src/app/actions/notifications.ts`
- `src/app/actions/operations.ts`
- `src/app/actions/operator-edits.ts`
- `src/app/actions/operator-modules.ts`
- `src/app/actions/operator-saved-filters.ts`
- `src/app/actions/operator-store-network.ts`
- `src/app/actions/operator-task-queue.ts`
- `src/app/actions/operator-team.ts`
- `src/app/actions/operator-tools.ts`
- `src/app/actions/panel-completion.ts`
- `src/app/actions/payment-reversal.ts`
- `src/app/actions/payments.ts`
- `src/app/actions/personal-organization.ts`
- `src/app/actions/portal.ts`
- `src/app/actions/preapprovals.ts`
- `src/app/actions/products.ts`
- `src/app/actions/provision.ts`
- `src/app/actions/push.ts`
- `src/app/actions/reconciliation-resolution.ts`
- `src/app/actions/reconciliation.ts`
- `src/app/actions/referrals.ts`
- `src/app/actions/request-management.ts`
- `src/app/actions/retail-sales.ts`
- `src/app/actions/sales-customers.ts`
- `src/app/actions/search.ts`
- `src/app/actions/settings-installments.ts`
- `src/app/actions/settings-revert.ts`
- `src/app/actions/store-access-terms.ts`
- `src/app/actions/store-announcements.ts`
- `src/app/actions/store-assistant.ts`
- `src/app/actions/store-edits.ts`
- `src/app/actions/store-modules.ts`
- `src/app/actions/store-pix-change.ts`
- `src/app/actions/store-registration.ts`
- `src/app/actions/store-saved-filters.ts`
- `src/app/actions/store-signup.ts`
- `src/app/actions/store-terms-branch.ts`
- `src/app/actions/store-terms-closure.ts`
- `src/app/actions/store-terms-publication.ts`
- `src/app/actions/store-terms-representation.ts`
- `src/app/actions/store-terms-signing.ts`
- `src/app/actions/store-tools.ts`
- `src/app/actions/stores.ts`
- `src/app/actions/support-assistant.ts`
- `src/app/actions/system-module.ts`
- `src/app/actions/team.ts`
- `src/app/actions/unit-goals.ts`
- `src/app/actions/units.ts`
- `src/app/actions/ux-payments.ts`
- `src/app/actions/ux-wave.ts`
- `src/app/actions/wave2.ts`
- `src/app/actions/wave3.ts`
- `src/app/actions/wave5.ts`
- `src/app/actions/wave6.ts`
- `src/app/actions/whatsapp.ts`

## Proxima revisao de contrato

1. Agrupar endpoints por dominio e marcar consumidor Next, cliente, webhook, cron ou parceiro.
2. Para cada operacao, registrar autenticacao, MFA, permissao, unidade ativa, corpo/params, status e formato da resposta.
3. Registrar tabelas/RPC/funcoes SQL e os efeitos externos, inclusive retry/idempotencia.
4. Escolher uma leitura sem dados sensiveis e comparar a resposta Go com o contrato atual antes de migrar gravacoes.
5. Nao habilitar trafego Go nem remover handlers Next enquanto houver consumidor sem prova de equivalencia.

## Progresso posterior do serviço Go (27/12/2026)

O serviço também expõe `GET /api/operador/financeiro/resumo`, chamado diretamente pelo Server Component `/operador/financeiro` quando `GO_BACKEND_INTERNAL_URL` está configurada. O endpoint autentica o JWT Supabase, exige membership de operador ativa com MFA AAL2 via `private.is_operator()`, reutiliza as RPCs existentes de recebimentos, calendário, repasses, tesouraria e fila de antecipações, e lê as mesmas tabelas sob `SET LOCAL ROLE authenticated`. Sem a URL Go, o Server Component conserva as leituras Next anteriores. O endpoint tem teste pgx em PostgreSQL descartável; não adiciona rota em `src/app/api` nem remove consumidor Next.

O Server Component `/operador/financeiro/recebimentos` também pode encaminhar sua leitura paginada a `GET /api/operador/financeiro/recebimentos` no Go quando `GO_BACKEND_INTERNAL_URL` está configurada. O endpoint reutiliza `operator_billing_installment_page` sob a role `authenticated`; filtros de visão, loja, período, busca e página são mantidos, com membership ativa e MFA verificadas por `private.is_operator()`. Sem a URL Go, permanece a chamada RPC Next. Opções de lojas, contexto de venda e exportação CSV continuam no Next; a exportação não foi migrada.

`GET /api/cliente/calendario` também pode ser encaminhada ao Go pelo Route Handler Next quando há cookie de sessão do cliente e `GO_BACKEND_INTERNAL_URL`. O Go valida o token customizado na RPC `customer_overview` sob `SET LOCAL ROLE authenticated` e gera o mesmo ICS sem expor a visão financeira no corpo. Sem configuração, indisponibilidade do Go ou sessão de cadastro/prévia, a implementação Next permanece disponível. A sessão usa token customizado por hash, não JWT Supabase; o handler Go não usa o middleware JWT.

`GET /api/ready` pode encaminhar a verificação ao ping PostgreSQL do Go; mantém `{ "ready": boolean }`, status 200/503 e `no-store`. Se o Go estiver indisponível ou não pronto, a rota continua usando a consulta Next existente à tabela `stores`.

`GET /api/cliente/meus-dados` pode encaminhar o token customizado do cookie ao Go somente como Bearer interno. O Go chama a RPC `customer_self_export` sob a role `authenticated`; sem sessão, erro de serviço ou resposta incompatível, Next conserva a RPC atual. A exportação segue JSON anexado e `no-store`.

## Rotas migradas em paralelo (26/12/2026)

- `GET /api/v1/catalogo`, `/vendas`, `/antecipacoes`, `/clientes`, `/parcelas`, `GET /api/v1/produtos?sku=...`, `/api/v1/clientes/{cpf}` e `/api/v1/solicitacoes/{protocolo}`: implementação Go/pgx direto via `STORE_API_DATABASE_URL` e wrappers SQL `credmais_go_partner_api`, com autenticação de chave, rate limit, escopo por recurso, isolamento por unidade e projeções explícitas. O adaptador Next conserva fallback. `POST /api/v1/produtos` também usa Go condicional e delega a importação idempotente ao RPC SQL existente; `POST /api/v1/clientes` usa Go condicional com fallback Next. Provisionamento do login restrito/ativação permanecem pendentes.
- `GET /api/loja/home-insights`: implementacao Go adicionada; consumidor Next ainda ativo. Validacao e limites estao em `go-backend-migration-plan.md`.
- `GET /api/operador/anexo/{id}`: Go valida JWT, membership operador ativa, MFA AAL2, papel `admin|analyst|finance`, termos aceitos e RLS; a função privada registra `customer_attachment.accessed` antes de liberar metadados do Storage. O Route Handler Next encaminha a sessão por Bearer JWT somente quando `GO_BACKEND_INTERNAL_URL` está configurada, preserva redirects de MFA/termos e mantém o caminho Next como fallback sem a variável. A migration e as funções ficam em `private`, sem grant direto de `object_path` na tabela. Teste da rota e teste SQL específico passaram em PostgreSQL descartável; a suíte completa passou 259/300, com casos representativos das falhas reproduzidos no commit base.
- A ativação de tráfego exige configurar e implantar o serviço Go com JWT e login PostgreSQL restrito, além de configurar `GO_BACKEND_INTERNAL_URL`; nenhuma configuração ou deploy de produção foi feita nesta fatia.

`POST /api/v1/clientes` migrou para Go condicional, mantendo o fallback Next. Preserva `clientes:gravar`, confirmação explícita de base legal, limite de 256 KiB/500 linhas, idempotência e resposta sem dados pessoais. A migration `202612270579_go_store_api_customer_import.sql` cria wrappers restritos que delegam à importação SQL existente; deve ser aplicada antes de ativar tráfego Go no ambiente.

## Documentos do cliente (27/12/2026)

`GET /api/cliente/documento` agora tem implementação Go condicional e preserva o gerador Next como fallback. O token do cookie segue somente em Bearer interno; Go valida a sessão pela RPC existente `customer_overview` sob `SET LOCAL ROLE authenticated`. A rota cobre comprovante de compra, recibos de entrada/acordo/parcela/lote, quitação, nada-consta e extrato anual, preservando regras de elegibilidade, centavos, datas de Brasília, WinAnsi e `no-store`. Não há migration ou grant novo. A validação passou em PostgreSQL 16 descartável, Go race/vet/build, lint, typecheck e Node 1.963/1.963; nenhum tráfego Go ou produção foi ativado.

## Contrato PDF do cliente no Go (27/12/2026)

`GET /api/cliente/contrato/[saleId]` agora tem implementação Go condicional. Go consulta `customer_contract` sob `SET LOCAL ROLE authenticated`; somente após a autorização do cliente chama `audit_customer_contract_access` com a chave privada e canal `customer_session`, e só depois lê o objeto do bucket privado `sale-contracts`. PDF aceito retorna os bytes originais somente quando SHA-256 confere; contratos sem PDF imutável usam o gerador equivalente ao template Next. A rota mantém o nome de arquivo e `private, no-store`. Sem resposta válida do Go, o adaptador mantém o fluxo Next. Não houve migration, grant, mudança de dados ou ativação de tráfego.

Verificações: Go race/vet/build, lint, typecheck, build Next e Node (1.964/1.964) passaram; os testes SQL de contrato passaram em PostgreSQL 16 descartável (2/2). O teste pgx dedicado requer `GO_CUSTOMER_CONTRACTS_TEST_ADMIN_URL` e ficou ignorado nesta rodada.

## Anexos de atendimento do cliente no Go (27/12/2026)

`GET /api/cliente/anexo/[id]` agora tem implementação Go condicional. A função existente `customer_attachment_access` valida o token, vínculo do cliente, registra auditoria e devolve somente o caminho autorizado ou o marcador de retenção; Go usa `service_role` apenas para essa RPC e só então solicita URL assinada por 60 segundos ao bucket privado `customer-attachments`. Mantém `401`, `400`, `404`, `410`, `503`, os cabeçalhos `no-store`, `no-referrer` e `noindex`, e o redirect `302`. Sem URL Go ou falha anterior à auditoria, o Next mantém o fluxo atual; após auditoria, o proxy não repete a RPC em falha de assinatura. Sem migration, grant, dados ou ativação de tráfego.

`POST /api/cliente/anexo` também pode encaminhar ao Go. O Next conserva o limite de corpo de 10 MiB + 64 KiB e o redirect da jornada; Go valida o token customizado, o tipo real do arquivo, os limites, o pedido e a versão anterior pela RPC existente, envia ao mesmo bucket privado e registra o anexo. Sem `GO_BACKEND_INTERNAL_URL`, o helper Next continua atendendo. Depois de enviar o corpo ao Go, uma falha de transporte não repete a escrita pelo Next, pois a resposta pode ter sido perdida após o registro; a tela mostra o erro para que a pessoa tente novamente. Sem migration, grant, dados, mudança na rota `/api/cliente/pedido` ou ativação de tráfego.

`GET /api/operador/cadastros/{id}/cartao-cnpj` pode encaminhar a leitura ao Go quando `GO_BACKEND_INTERNAL_URL` está configurada. A rota Next mantém o gate `operatorCan(..., "admin")`; Go valida o JWT, e `audit_store_signup_document_access` repete a autorização e registra auditoria antes de devolver o caminho. Go só assina uma URL de 60 segundos no bucket privado `store-registration-documents`. Sem a variável, a implementação Next existente continua atendendo. Não há migration, grant, alteração de dados nem ativação de tráfego.

`GET /api/operador/auditoria/documento/{id}` também pode usar Go condicionalmente. Next mantém o gate da função `auditor`; sob a role PostgreSQL `authenticated`, a RPC existente `authorize_operator_function_audit_document` revalida `credit_document_read`, elegibilidade/retenção e grava auditoria antes de retornar o caminho. Go assina somente no bucket privado `application-documents` por 60 segundos. Sem Go configurado, o fluxo Next segue ativo; não há mudança de schema ou grants.

## Encerramento de sessão do cliente no Go (27/12/2026)

`POST /api/cliente/sair` pode encaminhar a revogação do token customizado ao Go, que chama `customer_logout` sob `authenticated`. A resposta de sucesso permite ao Next continuar encerrando uma sessão de cadastro e apagar todos os cookies originais; se o Go falhar, o Next mantém a RPC atual como fallback. A RPC e seus grants já existiam; nenhuma migration ou configuração de produção foi alterada.
