# Inventário do painel administrativo para PC

Inventário da etapa 1 do guia `CredCompras-Admin-PC-Guia-Completo-para-Claude.md`, conferido no checkout em 24/12/2026. A contagem considera somente `src/app/operador/**/page.tsx`; ações, APIs e exportações são dependências da página, não rotas adicionais.

## Base

| Item | Evidência |
|---|---|
| Branch | `melhoria/admin-pc-unico`, criada de `origin/melhoria/fluxo-credito-2412` |
| Tip da melhoria | `830c007a514987c18f1432eecb356477ee0b1248` |
| Tip de `main` | `591620ecc5d2b552d13ae010f0c89a42cc7d0d89` |
| Merge com `origin/main` | já estava incorporado; resultado `830c007a514987c18f1432eecb356477ee0b1248` |
| Migrations presentes | `202612240560_drop_unused_functions.sql`, `202612240561_online_form_terms_documents.sql`, `202612240562_receivables_effective_due.sql`, `202612240563_finance_calendar.sql`, `202612240564_online_form_human_review.sql` |
| Rotas | 115 no código e 115 no guia; sem rota faltante em qualquer lado |

O checkout estava limpo antes da troca de branch. Não foram executados build, testes, servidor, WSL, Docker, captura ou prévia local, conforme a restrição desta etapa.

## Matriz de rotas

Os módulos usam exatamente os dez grupos da seção 9. Para manter a tabela legível, a coluna `guia` aponta para o item curto abaixo; ela representa o par “o que sai / o que entra” da linha correspondente do guia. `—` em título significa que não há literal de título/heading em `page.tsx` (o título pode vir de componente compartilhado ou de um fluxo filho). Em ações, `src/app/actions/x:y` significa funções importadas de `src/app/actions/x.ts`; `rpc:x` é a RPC chamada no código da página. `não identificado` em permissão significa que a checagem não está textualizada na própria página e precisa ser confirmada no layout/componente usado.

| Rota | Módulo | Título/heading literal | Papel/permissão lido no código | Ações/RPCs principais | Links admin relevantes | guia |
|---|---|---|---|---|---|---|
| `/operador` | Entrada, busca e trabalho do dia | — | `requireOperator` | `lib/operator/navigation` | — | E1 |
| `/operador/caixa` | Entrada, busca e trabalho do dia | Precisa de você | não identificado | `src/app/actions/inbox:snoozeInboxItem` | notificações, saúde, fila, pendências, tarefas, cobrança hoje, atendimentos, suporte | E1 |
| `/operador/busca` | Entrada, busca e trabalho do dia | — | `requireOperator`; `operatorCan(credit)` | — | — | E2 |
| `/operador/pendencias` | Entrada, busca e trabalho do dia | Pendências | `requireOperator` | `src/app/actions/operator-task-queue:saveQueueTask,completeQueueTask,completeQueueTasks,claimQueueTask,moveQueueTask,deleteQueueTask,addQueueComment`; `rpc:operator_task_queue_case,operator_task_queue,operator_task_team_counts` | caixa, pós-venda, atendimentos | E3 |
| `/operador/tarefas` | Entrada, busca e trabalho do dia | Meus lembretes | `requireOperator`; `operatorCan(credit)`, `operatorCan(finance)` | componentes de tarefas; sem RPC literal na página | — | E3 |
| `/operador/notificacoes` | Entrada, busca e trabalho do dia | Notificações | `requireOperator` | `src/app/actions/notifications:markAllNotificationsRead`; `src/app/actions/personal-organization:manageNotifications` | — | E4 |
| `/operador/ajuda` | Entrada, busca e trabalho do dia | Ajuda; Atalhos de teclado | `requireOperator`; `operatorCan(credit)` | — | — | E4 |
| `/operador/conta` | Entrada, busca e trabalho do dia | — | `requireOperator` | — | — | E5 |
| `/operador/demonstracao` | Entrada, busca e trabalho do dia | Link de demonstração | `requireOperator` | `src/app/actions/demo:createDemoLink` | — | E5 |
| `/operador/fila` | Crédito, análise e aceite | Fila de análise | `requireOperator`; `operatorCan(credit)`, `operatorCan(admin)` | `src/app/actions/credit-queue:assignFromQueue,claimNextApplication,setApplicationPriority,setAutoAssign`; `src/app/actions/operator-saved-filters:deleteQueueFilter,saveQueueFilter`; `src/app/actions/operator-tools:saveResponseTarget`; `rpc` via essas ações | solicitações, fichas, análise, detalhe da solicitação | C1 |
| `/operador/fichas` | Crédito, análise e aceite | — | `requireOperatorPermission(credit)` | — | — | C2 |
| `/operador/analise` | Crédito, análise e aceite | Analisar em sequência; Documento | não identificado | `analysis-view.tsx`; controles de decisão | CPF seguro, voltar à fila | C3 |
| `/operador/solicitacoes` | Crédito, análise e aceite | — | `requireOperator`; `operatorCan(credit)` | `src/app/actions/operator-saved-filters:deleteRequestsView,saveRequestsView`; loaders `application-list,saved-requests-view` | detalhe da solicitação | C4 |
| `/operador/solicitacoes/[id]` | Crédito, análise e aceite | — | não identificado | `src/app/actions/applications:startApplicationReview`; `src/app/actions/improvements:assignApplication`; `src/app/actions/application-detail:setApplicationPriorityOnSheet`; `lib/operator/load-application` | restrições, tarefas | C4 |
| `/operador/consultas` | Crédito, análise e aceite | — | não identificado | `src/app/actions/bureau:refreshBureauCatalog` | configurações de consultas | C5 |
| `/operador/consultas/[id]` | Crédito, análise e aceite | — | `requireOperator`; `operatorCan(admin)` | `src/app/actions/bureau:resolveBureauSubmission`; `rpc:get_bureau_consultation_result` | consultas | C5 |
| `/operador/pre-aprovados` | Crédito, análise e aceite | — | `requireOperatorPermission(credit)` | `src/app/actions/preapprovals:grantPreapproval,revokePreapproval`; `src/app/actions/credit-lists:editPreapproval,extendPreapprovals,remindStoreAboutOffers`; `rpc:operator_preapproval_list` | — | C6 |
| `/operador/restricoes` | Crédito, análise e aceite | Restrições de CPF | `requireOperatorPermission(credit)` | `src/app/actions/operations:removeCpfRestriction`; `src/app/actions/credit-lists:addCpfRestrictionDetailed,editCpfRestriction`; `rpc:cpf_restriction_links` | — | C6 |
| `/operador/identidade` | Crédito, análise e aceite | — | `requireRole([operator])`; `operatorCan(credit)` | `actions.ts:reviewContractIdentity`; `rpc:list_contract_identity_reviews` | — | C7 |
| `/operador/contratos` | Crédito, análise e aceite | — | `requireOperator`; `operatorCan(credit)` | `src/app/actions/wave3:remindContract`; `lib/operator/sales-customers-view` | — | C7 |
| `/operador/clientes` | Clientes e qualidade cadastral | — | `requireOperator`; `operatorCan(admin)`, `operatorCan(credit)` | `lib/operator/customers` | CPF seguro, cobrança hoje | Q1 |
| `/operador/cpf/r/[ref]` | Clientes e qualidade cadastral | Referências | `requireOperator`; `operatorCan(credit)`, `operatorCan(finance)`, `operatorCan(admin)` | `src/app/actions/customer-management:updateCustomerReference`; `src/app/actions/compliance:linkCpf,unlinkCpf`; `src/app/actions/improvements:setCreditLimit`; `src/app/actions/preapprovals:grantPreapproval,revokePreapproval`; `src/app/actions/wave2:addOperatorCustomerNote,saveOperatorCustomerTags`; `rpc:operator_finance_customer` | vencidas | Q1 |
| `/operador/clientes/[id]/editar` | Clientes e qualidade cadastral | Editar cadastro | `requireRole([operator])`; `operatorCan(credit)`, `operatorCan(admin)` | `rpc:customer_contact_locked` | ficha CPF | Q2 |
| `/operador/clientes/[id]/contatos` | Clientes e qualidade cadastral | Recuperar contato de acesso | `requireRole([operator])`; `operatorCan(admin)` | `rpc:operator_customer_contact_info` | ficha CPF | Q2 |
| `/operador/cadastros-parecidos` | Clientes e qualidade cadastral | Cadastros semelhantes | `requireOperator`; `operatorCan(credit)` | `src/app/actions/sales-customers:linkCustomerSimilarity,reviewCustomerSimilarity`; `rpc:operator_customer_similarity_comparison,operator_customer_similarity_groups` | CPF seguro | Q3 |
| `/operador/contatos-invalidos` | Clientes e qualidade cadastral | — | `requireOperator` | `rpc:operator_invalid_contacts` | clientes | Q3 |
| `/operador/cobranca-hoje` | Cobrança e negociação | — | `requireOperator`; `operatorCan(finance)` | `src/app/actions/collection-send:sendCollectionToAll`; `src/app/actions/wave2:confirmAgreementProposal`; `src/app/actions/operator-edits:withdrawAgreementProposal`; `rpc:collection_queue_today,collection_policy_calendar` | financeiro | B1 |
| `/operador/cobrancas` | Cobrança e negociação | — | `requireOperator`; `operatorCan(finance)` | `rpc:operator_billing_installment_page,billing_summary,collection_policy_calendar` | cobrança hoje | B1 |
| `/operador/vencidas` | Cobrança e negociação | — | `requireOperator`; `operatorCan(finance)` | `rpc:operator_overdue_workbench,collection_policy_calendar` | cobrança hoje | B1 |
| `/operador/cobrancas/lembretes` | Cobrança e negociação | — | `requireOperator`; `operatorCan(finance)` | `src/app/actions/applications:retryNotification`; `rpc:operator_billing_reminder_page` | cobrança hoje, configurações de cobrança | B2 |
| `/operador/cobrancas/lote` | Cobrança e negociação | — | `requireOperator`; `operatorCan(finance)` | `rpc:billing_summary` | cobranças | B2 |
| `/operador/renegociacoes/[id]` | Cobrança e negociação | — | `requireOperator`; `operatorCan(finance)` | `src/app/actions/case-followup:decideCase`; `rpc:case_followup_renegotiation` | atendimentos | B3 |
| `/operador/equipe/cobranca` | Cobrança e negociação | Produtividade e prazos | `requireOperatorPermission(admin)` | `rpc:operator_collection_productivity,operator_queue_deadline_alerts` | equipe | B4 |
| `/operador/financeiro` | Financeiro, caixa e repasses | — | `requireOperator`; `operatorCan(finance)` | `rpc:operator_receivables_summary,operator_receivable_calendar,payout_status_summary,operator_treasury_summary` | recebimentos, repasses, tesouraria, movimentações, conciliação, fechamento, mensalidades | F1 |
| `/operador/financeiro/recebimentos` | Financeiro, caixa e repasses | — | `requireOperator`; `operatorCan(finance)` | `rpc:operator_billing_installment_page` | cobrança hoje | F1 |
| `/operador/conciliacao` | Financeiro, caixa e repasses | — | `requireOperator`; `operatorCan(finance)` | `rpc:operator_reconciliation_summary,operator_reconciliation_page` | conciliação Asaas, exportar, auditoria | F2 |
| `/operador/conciliacao/asaas` | Financeiro, caixa e repasses | Avisos do Asaas | `requireOperatorPermission(finance)` | `src/app/actions/reconciliation-resolution:retryAsaasWebhook` | conciliação | F2 |
| `/operador/financeiro/aprovacoes` | Financeiro, caixa e repasses | Aprovações financeiras | `requireOperatorPermission(finance)` | `src/app/actions/compliance:writeOffInstallment`; `src/app/actions/fees:markStoreFeePaid`; `src/app/actions/payments:approveManualPayment`; `src/app/actions/settings-revert:approveFinancialSetting`; `rpc:pending_ledger_approvals,pending_financial_setting_approvals` | contas Pix | F3 |
| `/operador/repasses` | Financeiro, caixa e repasses | — | `requireOperator`; `operatorCan(finance)` | `src/app/actions/payments:approveStoreAdvance,retryStorePayout`; `src/app/actions/advance-batch:approveStoreAdvanceBatch`; `src/app/actions/improvements:retryFailedPayouts`; `rpc:payout_status_summary,review_store_advance_batch` | contratos | F3 |
| `/operador/financeiro/contas-pix` | Financeiro, caixa e repasses | Trocas de conta Pix | `requireOperatorPermission(finance)` | `src/app/actions/store-pix-change:reviewStorePixChange`; `rpc:pending_store_pix_changes` | aprovações financeiras | F4 |
| `/operador/tesouraria` | Financeiro, caixa e repasses | — | `requireOperatorPermission(finance)` | `rpc:operator_treasury_summary,operator_cash_forecast,monthly_closing_by_store` | financeiro, repasses, conciliação, cobranças, cobrança hoje | F5 |
| `/operador/movimentacoes` | Financeiro, caixa e repasses | Movimentações financeiras | não identificado | `lib/operator/movements` | financeiro, conciliação | F5 |
| `/operador/custos` | Financeiro, caixa e repasses | — | `requireOperatorPermission(finance)` | `rpc:operator_treasury_summary` | — | F5 |
| `/operador/fechamento` | Financeiro, caixa e repasses | — | `requireOperator`; `operatorCan(admin)`, `operatorCan(finance)` | `src/app/actions/wave3:setOperationGoal`; `rpc:monthly_closing,monthly_closing_by_store` | conciliação | F6 |
| `/operador/mensalidades` | Financeiro, caixa e repasses | — | `requireOperator`; `operatorCan(finance)` | `src/app/actions/fees:createStoreFeeCharge,markStoreFeePaid,cancelStoreFee,registerStoreFeeBoleto`; `src/app/actions/financial-management:correctOpenFee`; `src/app/actions/operator-edits:reopenStoreFee` | — | F7 |
| `/operador/mensalidades/revisao` | Financeiro, caixa e repasses | Faturas durante inatividade | `requireOperatorPermission(finance)` | `rpc:operator_inactive_monthly_fees` | mensalidades | F7 |
| `/operador/lojas` | Lojas, vendas e operações comerciais | — | `requireOperator`; `operatorCan(admin)` | `rpc:operator_store_directory_snapshot` | nova loja, mensalidades | L1 |
| `/operador/lojas/[id]` | Lojas, vendas e operações comerciais | — | `operatorCan(credit)` | `lib/operator/load-store,store-directory.mjs` | cadastros de lojas | L1 |
| `/operador/lojas/[id]/cadastro` | Lojas, vendas e operações comerciais | — | `requireOperatorPermission(admin)` | `lib/operator/store-directory.mjs` | — | L1 |
| `/operador/lojas/nova` | Lojas, vendas e operações comerciais | Cadastrar loja | `requireOperatorPermission(admin)` | — | lojas, cadastros | L2 |
| `/operador/lojas/cadastros` | Lojas, vendas e operações comerciais | — | `requireOperatorPermission(admin)` | `src/app/actions/store-signup:revokeStoreSignupInvite` | — | L2 |
| `/operador/lojas/cadastros/[id]` | Lojas, vendas e operações comerciais | — | `requireOperatorPermission(admin)` | `src/app/actions/store-signup:approveStoreSignup,rejectStoreSignup,retryStoreSignupDocumentCleanup`; `src/app/actions/admin-management:reanalyzeStoreSignup`; `rpc:matrix_branch_payout_preview` | cadastros de lojas | L2 |
| `/operador/vendas` | Lojas, vendas e operações comerciais | Vendas | `requireOperator`; `operatorCan(credit)`, `operatorCan(finance)` | `rpc:operator_sales_monthly_totals,operator_finance_customer` | solicitações | L3 |
| `/operador/pos-venda` | Lojas, vendas e operações comerciais | Pós-venda | `requireOperator` | `src/app/actions/case-followup:recordCaseFollowup`; `rpc:case_followup_aftersales,case_followup_history` | — | L3 |
| `/operador/cancelamentos` | Lojas, vendas e operações comerciais | — | `requireOperator`; `operatorCan(finance)` | `src/app/actions/store-tools:decideSaleCancellation` | vendas | L4 |
| `/operador/funil-comercial` | Lojas, vendas e operações comerciais | — | `requireOperatorPermission(finance)` | `rpc:commercial_funnel` | — | L5 |
| `/operador/prospeccao` | Lojas, vendas e operações comerciais | Prospecção | `requireOperatorPermission(admin)` | `src/app/actions/operator-modules:moveOperatorProspect`; `rpc:operator_team` | cadastros, nova loja | L5 |
| `/operador/rua` | Lojas, vendas e operações comerciais | — | `requireOperator`; `operatorCan(admin)`, `operatorCan(finance)` | `src/app/actions/financial-management:reassignFieldSeller,reverseCommissionMark`; `src/app/actions/field:decideFieldCommissionCancellation,payFieldCommissions,saveFieldAgent`; `src/app/actions/growth:setFieldGoal`; `rpc:operator_field_summary` | comissões de rua | L5 |
| `/operador/indicacoes` | Lojas, vendas e operações comerciais | — | `requireOperator`; `operatorCan(finance)`, `operatorCan(admin)`, `operatorCan(credit)` | `src/app/actions/referrals:setReferralStatus`; `rpc:operator_referrals` | configurações de indicações, solicitações, lojas | L5 |
| `/operador/saude-lojas` | Lojas, vendas e operações comerciais | Saúde das lojas | `requireOperator` | `rpc:stores_health,operator_store_goals` | — | L6 |
| `/operador/avaliacoes` | Lojas, vendas e operações comerciais | Avaliações | `requireOperator` | `src/app/actions/growth:replyCustomerRating`; `rpc:operator_ratings_totals` | solicitações, lojas | L6 |
| `/operador/materiais` | Lojas, vendas e operações comerciais | Novo material | `requireOperator` | `src/app/actions/admin-management:deleteMaterial,deleteMaterialsBatch,retryMaterialCleanup`; `src/app/actions/materials:setMaterialActive` | — | L6 |
| `/operador/atendimentos` | Atendimento e comunicação | — | não identificado | — | — | A1 |
| `/operador/suporte` | Atendimento e comunicação | — | `requireOperator` | — | — | A1 |
| `/operador/suporte/[id]` | Atendimento e comunicação | Suporte às lojas; Chamado de suporte | `requireOperator` | — | — | A1 |
| `/operador/entregas` | Atendimento e comunicação | — | `requireOperator`; `operatorCan(admin)` | `src/app/actions/delivery-recovery:recoverOperationalDelivery` | saúde, contatos inválidos | A2 |
| `/operador/mensagens` | Atendimento e comunicação | — | `requireOperatorPermission(admin)` | `admin-message-editor` | — | A3 |
| `/operador/respostas` | Atendimento e comunicação | Respostas prontas | `requireOperator` | `admin-reply-library` | — | A3 |
| `/operador/whatsapp` | Atendimento e comunicação | — | `requireOperatorPermission(admin)` | `src/app/actions/whatsapp:addWhatsAppSender,disconnectWhatsAppSender,makeWhatsAppSenderPrimary,removeWhatsAppSender,saveAlertPhones,sendWhatsAppTest`; `rpc:operator_alert_phones,operator_whatsapp_senders,operator_whatsapp_sender_registry_managed` | lembretes | A3 |
| `/operador/comunicados` | Atendimento e comunicação | Comunicados | `requireOperator`; `operatorCan(admin)` | `rpc:operator_announcement_page` | — | A4 |
| `/operador/avisos-clientes` | Atendimento e comunicação | Avisos no app do cliente | `requireOperator`; `operatorCan(admin)` | `src/app/actions/admin-management:editCustomerAnnouncement,duplicateAnnouncement`; `src/app/actions/wave5:createCustomerAnnouncement,deleteCustomerAnnouncement` | — | A4 |
| `/operador/painel` | Gestão, resultados e relatórios | — | `operatorCan(credit)`, `operatorCan(finance)` | `dashboard-view.tsx`; `rpc:operator_dashboard` via loader | caixa, fila | G1 |
| `/operador/tv` | Gestão, resultados e relatórios | Visão da operação | `requireOperator` | `rpc:sales_since_summary,billing_summary`; `AdminWallRotator` | painel, caixa, fila, cobrança hoje, suporte, saúde | G2 |
| `/operador/indicadores` | Gestão, resultados e relatórios | Indicadores da operação | `requireOperator` | `rpc:operator_insights,analyst_stats,collection_recovery,risk_concentration,sales_since_summary` | fechamento, contatos inválidos | G3 |
| `/operador/indicadores/risco` | Gestão, resultados e relatórios | — | `requireOperator` | `lib/operator/board-indicators` | safra, indicadores, exportação de vencidas | G3 |
| `/operador/safra` | Gestão, resultados e relatórios | Inadimplência por safra | `requireOperator`; `operatorCan(finance)` | `rpc:vintage_installment_defaults` | — | G3 |
| `/operador/relatorios` | Gestão, resultados e relatórios | — | `requireOperator` | `rpc:financial_report,sales_cohort_report` | financeiro | G4 |
| `/operador/relatorios/montar` | Gestão, resultados e relatórios | Montar relatório; Resumo | `requireOperator` | `src/app/actions/personal-organization:manageReportPreset,saveReportPreset`; `lib/operator/report-builder,report-presets` | relatórios | G4 |
| `/operador/relatorios/atendimentos` | Gestão, resultados e relatórios | Atendimentos | `requireOperator` | `rpc:operator_service_report` | relatórios | G5 |
| `/operador/relatorios/recebimentos` | Gestão, resultados e relatórios | Composição dos recebimentos | `requireOperatorPermission(finance)` | `lib/operator/receipt-components` | relatórios | G5 |
| `/operador/equipe` | Administração, segurança e auditoria | — | `requireOperatorPermission(admin)` | `src/app/actions/operator-team:setOperatorAccess`; `src/app/actions/access-review:recordAccessReview`; `src/app/actions/improvements:resetUserMfa`; `src/app/actions/compliance:endUserSessions`; `rpc:operator_team,user_recent_sessions` | funções da equipe | D1 |
| `/operador/equipe/funcoes` | Administração, segurança e auditoria | Acessos por função | `requireOperatorPermission(admin)` | `actions.ts:changeOperatorFunction,inviteOperatorFunction`; `rpc:operator_function_team` | equipe | D1 |
| `/operador/funcoes` | Administração, segurança e auditoria | — | não identificado | `actions.ts:recordOperatorFunctionContact,replyOperatorFunctionSupport`; `rpc:operator_function_collection,operator_function_support,operator_function_audit` | — | D1 |
| `/operador/seguranca` | Administração, segurança e auditoria | — | `requireOperator`; `operatorCan(admin)` | `src/app/actions/compliance:endUserSessions`; `rpc:operator_team,user_recent_sessions` | auditoria, equipe | D2 |
| `/operador/lgpd` | Administração, segurança e auditoria | — | `requireOperator`; `operatorCan(admin)` | `src/app/actions/admin-management:correctLgpdRequest`; `src/app/actions/operator-tools:createLgpdRequest,resolveLgpdRequest`; `src/app/actions/system-module:remindLgpdRequest`; `src/app/actions/compliance:anonymizeCustomer` | — | D2 |
| `/operador/auditoria` | Administração, segurança e auditoria | — | `requireOperator`; `operatorCan(admin)` | `rpc:store_member_emails,operator_team` | auditoria | D2 |
| `/operador/saude` | Administração, segurança e auditoria | — | não identificado | `AdminLiveRefresh` | entregas | D3 |
| `/operador/configuracoes` | Configurações e regras de negócio | Configurações | `requireOperatorPermission(admin)` | — | — | S1 |
| `/operador/configuracoes/gestao` | Configurações e regras de negócio | Gestão | `requireOperatorPermission(admin)` | — | fila, fechamento, mensagens, WhatsApp, equipe, conta, saúde, LGPD | S1 |
| `/operador/configuracoes/historico` | Configurações e regras de negócio | Histórico de alterações | `requireOperatorPermission(admin)` | `src/app/actions/settings-revert:revertSettingsChange`; `rpc:operator_settings_history,operator_team` | — | S1 |
| `/operador/configuracoes/aprovacao-automatica` | Configurações e regras de negócio | — | não identificado | `src/app/actions/flow:saveAutoApproval,saveCreditSecondReviewThreshold` | — | S2 |
| `/operador/configuracoes/documentos` | Configurações e regras de negócio | Privacidade e documentos | `requireOperatorPermission(admin)` | `rpc:document_retention_preview` | LGPD, saúde | S2 |
| `/operador/configuracoes/validade` | Configurações e regras de negócio | — | `requireOperatorPermission(admin)` | `src/app/actions/flow:saveApprovalValidity` | — | S2 |
| `/operador/configuracoes/contrato` | Configurações e regras de negócio | — | `requireOperatorPermission(admin)` | `src/app/actions/contracts:saveContractTemplate` | — | S3 |
| `/operador/configuracoes/contratos-loja` | Configurações e regras de negócio | Contratos da loja | `requireOperatorPermission(admin)` | `src/app/actions/store-terms-publication:proposeStoreTermsPublication,decideStoreTermsPublication`; `src/app/actions/store-terms-closure:reviewStoreTermsClosure`; `rpc:store_terms_publication_ready,store_terms_release_sources,store_terms_closure_requests` | filiais, minutas, lojas | S3 |
| `/operador/configuracoes/contratos-loja/filiais` | Configurações e regras de negócio | Adesão de filiais | `requireOperatorPermission(admin)` | `src/app/actions/store-terms-branch:prepareStoreTermsBranch`; `rpc:store_terms_branch_sources` | contratos da loja | S3 |
| `/operador/configuracoes/contratos-loja/encerramento` | Configurações e regras de negócio | Prévia do encerramento | `requireOperatorPermission(admin)` | `rpc:store_terms_closure_preview` | contratos da loja | S3 |
| `/operador/configuracoes/cobranca` | Configurações e regras de negócio | — | `requireOperatorPermission(admin)` | `src/app/actions/fees:saveCollectionPolicy` | lembretes, vencidas, financeiro | S4 |
| `/operador/configuracoes/feriados` | Configurações e regras de negócio | — | `requireOperator`; `operatorCan(admin)` | `src/app/actions/wave2:addHoliday,removeHoliday`; `src/app/actions/admin-management:editHoliday` | — | S4 |
| `/operador/feriados` | Configurações e regras de negócio | — | `requireOperator` | — | — | S4 |
| `/operador/configuracoes/parcelamento` | Configurações e regras de negócio | — | `requireOperatorPermission(admin)` | `src/app/actions/settings-installments:saveInstallmentLimits` | — | S5 |
| `/operador/configuracoes/descontos` | Configurações e regras de negócio | — | não identificado | `src/app/actions/compliance:saveAgreementMaxDiscount` | — | S5 |
| `/operador/configuracoes/tarifas` | Configurações e regras de negócio | — | `requireOperatorPermission(admin)` | `src/app/actions/fees:savePlatformFees`; `rpc:platform_tariff_schedule` | mensalidades, financeiro | S5 |
| `/operador/configuracoes/taxas` | Configurações e regras de negócio | — | `requireOperatorPermission(admin)` | `src/app/actions/stores:saveDefaultAddonRate` | financeiro | S5 |
| `/operador/configuracoes/repasses` | Configurações e regras de negócio | — | não identificado | `src/app/actions/ux-payments:saveDualApprovalLimit,savePayoutAutoLimit,savePayoutBatching` | repasses, financeiro | S6 |
| `/operador/configuracoes/comissoes-rua` | Configurações e regras de negócio | — | `requireOperatorPermission(admin)` | `src/app/actions/field:saveFieldCommissionPolicy`; `rpc:get_field_commission_policy` | rua | S6 |
| `/operador/configuracoes/indicacoes` | Configurações e regras de negócio | — | `requireOperatorPermission(admin)` | `src/app/actions/referrals:saveReferralSettings` | indicações | S6 |
| `/operador/configuracoes/atendimento` | Configurações e regras de negócio | — | `requireOperatorPermission(admin)` | `src/app/actions/improvements:saveServiceHours` | — | S7 |
| `/operador/configuracoes/avisos` | Configurações e regras de negócio | — | `requireOperatorPermission(admin)` | `src/app/actions/improvements:savePlatformNotice` | — | S7 |
| `/operador/configuracoes/contato` | Configurações e regras de negócio | — | `requireOperatorPermission(admin)` | `src/app/actions/fees:saveBeneficiaryContact` | — | S7 |
| `/operador/configuracoes/consultas` | Configurações e regras de negócio | — | `requireOperatorPermission(admin)` | `src/app/actions/bureau:saveBureauSettings`; `src/app/actions/ux-wave:saveBureauBundles` | consultas | S8 |
| `/operador/configuracoes/integracoes` | Configurações e regras de negócio | — | `requireOperatorPermission(admin)` | — | — | S8 |
| `/operador/configuracoes/funcoes-em-teste` | Configurações e regras de negócio | Funções em teste | `requireOperatorPermission(admin)` | `rpc:operator_team` | — | S9 |
| `/operador/configuracoes/ofertas` | Configurações e regras de negócio | — | não identificado | `src/app/actions/ux-payments:saveAgreementOfferRules` | — | S9 |
| `/operador/configuracoes/uso-do-produto` | Configurações e regras de negócio | Uso do produto | `requireOperatorPermission(admin)` | `lib/operator/product-usage` | — | S9 |

### Legenda dos itens do guia: “o que sai / o que entra”

| Código | Aplicação resumida |
|---|---|
| E1 | Sai atalho sem permissão e início concorrente; entra destino por perfil e “Precisa de você”. |
| E2 | Sai mistura com filtro local; entra busca global Ctrl+K com identificadores protegidos. |
| E3 | Saem tarefas repetidas e distribuição de fichas; entram motivo, prazo e ação possível. |
| E4 | Saem avisos sem destino e ajuda obsoleta; entram destinos autorizados e atalhos mantidos. |
| E5 | Sai confusão entre conta real e demonstração; entra perfil ativo e dados fictícios sinalizados. |
| C1 | Saem controles de atribuição no modo individual; entram etapa, motivo, tempo, ação principal e sequência. |
| C2 | Sai orientação genérica sobre documentos; entram pendências separadas de valor e arquivos. |
| C3 | Sai decisão automática/analista escolhido; entram documentos, valores e decisão humana confirmada. |
| C4 | Sai mistura de histórico com fila; entram histórico completo e retorno ao contexto. |
| C5 | Sai nova cobrança ao visualizar consulta; entra separação entre histórico e nova consulta. |
| C6 | Sai pré-aprovação tratada como contrato; entram validade, restrições e próximo passo. |
| C7 | Sai mistura de identidade, envio, entrega e aceite; entram etapas comprovadas e vínculos corretos. |
| Q1 | Sai CPF aberto e referência insegura; entram mascaramento, busca autorizada e referência protegida. |
| Q2 | Sai salvamento/perda acidental; entram edição e contatos separados com confirmação. |
| Q3 | Saem união automática e disparo a contato inválido; entra revisão sem exclusão de vínculos. |
| B1 | Sai mistura de vencimento e data efetiva; entram visões hoje/geral/vencidas coerentes. |
| B2 | Sai envio direto; entra prévia de destinatários, critérios, volume e exclusões. |
| B3 | Sai simulação confundida com acordo; entram dívida original, condições e confirmação. |
| B4 | Sai redistribuição de crédito pela cobrança; entram recursos e separação da equipe de cobrança. |
| F1 | Sai saldo zero em erro e recorte de data incorreto; entram janelas de 7/30 dias e composição explicada. |
| F2 | Sai divergência exibida como conciliada; entram visão geral, Asaas, origem e situação. |
| F3 | Sai repetição de repasse e confusão entre autorização/liquidação; entram alçadas, falhas e comprovantes. |
| F4 | Sai dado bancário exposto/troca silenciosa; entram mascaramento, validação e histórico. |
| F5 | Sai soma sem origem; entram extrato, categoria, período, direção e vínculo. |
| F6 | Sai fechamento sem pendências conhecidas; entram conferências e confirmação explícita. |
| F7 | Sai mistura entre revisão e cobrança; entram competência, loja, valor, motivo e aprovação. |
| L1 | Sai cadastro repetido; entra diretório, resumo e edição autorizada separada. |
| L2 | Sai confusão entre criação e pedido; entram fluxos distintos e pendências preservadas. |
| L3 | Sai estado único para venda/entrega/pós-venda; entram contrato, pagamento e histórico. |
| L4 | Sai cancelamento por clique e perda de histórico; entram motivo, efeitos e confirmação. |
| L5 | Sai oportunidade/indicação tratada como crédito; entram canal, origem e vínculo comercial. |
| L6 | Sai mistura de saúde, avaliação e material com crédito; entram consultas no contexto da rede. |
| A1 | Sai perda da origem do chamado; entram lista, histórico e retorno ao filtro. |
| A2 | Sai tentativa confundida com entrega de produto; entram canal, referência, tentativa e estado. |
| A3 | Sai envio ao selecionar modelo; entram rascunho, revisão, envio e confirmação de canal. |
| A4 | Sai confusão de público; entra confirmação de público, canal, quantidade e texto. |
| G1 | Sai comparação de bases sem cálculo; entra explicação de período, lojas e composição. |
| G2 | Sai TV do admin com atalhos/busca/rotação; entra redirecionamento autenticado ao painel. |
| G3 | Sai risco/desempenho sem recorte; entram período, base e origem explícitos. |
| G4 | Sai exportação sem recorte; entram catálogo, filtros, colunas permitidas e prévia. |
| G5 | Sai confusão entre atendimentos e recebimentos; entram unidade, intervalo e critério. |
| D1 | Sai remoção de usuários/permissões; entra preservação de equipe e funções restritas. |
| D2 | Sai exposição de dados/perda de trilha; entram privacidade, segurança, autor, data e resultado. |
| D3 | Sai falha apresentada como saúde; entram disponibilidade, falha e última atualização. |
| S1 | Saem listas extensas e alterações silenciosas; entram agrupamento, histórico e confirmação. |
| S2 | Sai mudança incidental de política/documentos/prazos; entram regras preservadas e análise humana. |
| S3 | Sai propagação de contrato sem revisão; entram escopo, versões aceitas e encerramento distinguido. |
| S4 | Saem calendários contraditórios; entram origem comum de cobrança/feriados e redirecionamento canônico. |
| S5 | Sai confusão entre percentual e valor; entram unidade, vigência, arredondamento e efeito. |
| S6 | Sai mistura de repasse/comissão/indicação; entram beneficiário, base, vigência e permissão. |
| S7 | Sai alteração sem prévia; entram canais, público e preferências separados. |
| S8 | Saem segredos expostos e chamadas ao abrir; entram parâmetros protegidos e ambiente distinguido. |
| S9 | Saem ativações durante a revisão; entram recursos experimentais, ofertas e uso separados por público. |

### Rotas ausentes

- Presentes no código e ausentes no guia: nenhuma (115/115).
- Presentes no guia e ausentes no código: nenhuma (115/115).
- Há links para dependências sem `page.tsx`, como `/operador/conciliacao/exportar`, `/operador/painel/exportar`, `/operador/relatorios/exportar` e `/operador/configuracoes/contratos-loja/minutas`; não são rotas da matriz solicitada, mas devem ser verificados em etapa própria.

## Diagnóstico da atribuição e da fila

| Ponto observado no guia | Resultado e evidência |
|---|---|
| Fila tem caixas, “Só as minhas”, atribuição em lote e “Atribuir a mim”. | Confirmado em `src/app/operador/fila/page.tsx:227-229` (filtro), `:258` (formulário em lote), `:374-378` (ação individual) e `:408-414` (seletor e botão em lote). |
| Ação individual não informa `user_id=me`. | Confirmado: o formulário em `src/app/operador/fila/page.tsx:374-378` envia somente `queueForm` e `application_id`; não há campo `user_id`. |
| Ausência do destino remove a atribuição. | Confirmado em `src/app/actions/credit-queue.ts:32-38`: destino ausente vira `null`, a RPC `assign_application` recebe `p_user_id: null`; `supabase/migrations/202611010029_panel_improvements.sql:131-133` apaga `application_assignments` quando `p_user_id is null`. A ação não é segura como “atribuir a mim” sem correção. |
| `private.auto_assign_application` só entra em `submitted` quando distribuição está ligada. | Confirmado em `supabase/sql-functions/private/auto_assign_application.sql:7-18` (e migration `202611120168_credit_workflow.sql:48-65`): exige mudança para `submitted`, `platform_settings.auto_assign_enabled=true`, e escolhe entre operadores ativos `admin`/`analyst` por carga. Não é a regra de operador único. |
| `public.claim_next_analysis_application` pega apenas ficha submetida sem responsável. | Confirmado em `supabase/sql-functions/public/claim_next_analysis_application.sql:14-22`: filtra `status='submitted'`, sem assignment, e retorna `null` se não encontrar; reserva o item nas linhas 24-31. Se todas já estiverem atribuídas, a fila antiga fica vazia. |
| Análise usa ordenação própria e carrega 300 itens. | Confirmado em `src/app/operador/analise/analysis-view.tsx:63-74`; filtra `in_review/submitted`, ordena prioridade/cliente aguardando/data e usa `.limit(300)`. Depois filtra responsáveis nas linhas 106-113. |
| Memória de visitados tem limite. | Confirmado em `src/lib/operator/analysis-next.ts:2-14`: `SEEN_LIMIT=50`, IDs via query string `seen`, e o próximo é o primeiro não visitado. Com mais de 50 itens pode revisitar itens antigos, conforme o próprio comentário `shortcut`. |
| Atalhos exibidos são J/K, mas a implementação exige Alt+Shift+J/K. | Confirmado e divergente: a UI anuncia J/K em `src/app/operador/fila/page.tsx:402-403`; o listener só aceita J/K quando `event.altKey && event.shiftKey` em `src/app/operador/fila/queue-keyboard-controls.tsx:15-18`. Enter é tratado nas linhas 21-23. A ajuda ainda documenta `Alt+Shift+F` para a fila em `src/app/operador/ajuda/page.tsx:10-12`. |
| TV, rotadores, navegação e busca ainda referenciam a TV do administrador. | Confirmado: `/operador/tv` chama `AdminWallRotator` e possui cenas/atalhos em `src/app/operador/tv/page.tsx:37-47`; `src/components/operator/admin-wall-rotator.tsx:7-17` mantém seleção/pausa; `src/lib/operator/navigation.ts:92,189` mantém descrição e item “Tela de acompanhamento” para admin; `src/components/operator/related-nav.tsx:20` mantém “Painel para TV”; `src/lib/operator/proto-nav.ts:80-91` inclui a paleta Ctrl+K. O arquivo `src/components/operator/tv-rotator.tsx:5-17` também existe, mas não tem consumidor encontrado no inventário. Não há redirecionamento de `/operador/tv` para `/operador/painel`. |

Conclusão: os pontos observados da seção 6 foram confirmados. O código atual ainda tem distribuição automática opcional, ação individual ambígua, “pegar próxima” restrito a fichas livres e divergência entre atalho anunciado e atalho executado. A regra de operador único descrita no guia não está comprovada no checkout.

## Estados reais e mapeamento da seção 5

| Domínio | Estados reais encontrados | Fonte |
|---|---|---|
| Ficha / `applications` | `draft`, `submitted`, `in_review`, `needs_information`, `approved`, `rejected`, `sale_completed`, `cancelled`; `expired` foi acrescentado pela expiração de aprovação | `supabase/migrations/202610310001_initial.sql:49-57`; `supabase/migrations/202611260301_application_approval_expiry.sql:1-3` |
| Venda / `sales` | `active`, `cancelled`, `paid` | `supabase/migrations/202610310001_initial.sql:135-140` |
| Entrada da venda | `not_required`, `pending`, `paid` | `supabase/migrations/202610310006_bank_payments_and_payouts.sql:13-26` |
| Parcela / `installments` | `scheduled`, `issued`, `sent`, `paid`, `overdue`, `failed`, `cancelled` | `supabase/migrations/202610310001_initial.sql:152-160` |
| Contrato / `sale_contracts` | `pending`, `accepted`, `cancelled` | `supabase/migrations/202611010026_sale_contracts.sql:20-28` |
| Acordo | `active`, `completed`, `cancelled`; parcelas de acordo: `open`, `paid`, `cancelled` | `supabase/migrations/202611010022_agreements.sql:11-16,41-50` |
| Entrega operacional de mensagem/contrato | `pending`, `reserved`, `sending`, `sent`, `failed`, `unknown`, `cancelled` | `supabase/migrations/202611060124_delivery_completion.sql:1-12` |
| Identidade | `not_configured`, `pending`, `processing`, `verified`, `failed`, `inconclusive`, `expired` | `supabase/migrations/202611130190_payment_capacity.sql:192-202`; `202611140192_vision_ocr_identity.sql:33` |

Mapeamento do quadro do guia:

- Link criado e ficha não enviada: pré-ficha/link em `pre_applications` (`new`/`opened`), ainda sem `applications` convertida; não é decisão de crédito.
- Falta valor/documento: `draft` ou `needs_information`, distinguindo os campos e documentos; `null` por falha de leitura não prova pendência.
- Completa para análise: `submitted`; revisão iniciada: `in_review`; pedido de informação: `needs_information`; correção recebida retorna a `submitted` por `private.submit_application_impl` (`202612240561...:196-205,277-280`).
- Aprovada sem venda: `approved`; venda concluída: `sale_completed`; recusada, cancelada ou expirada: `rejected`, `cancelled` ou `expired` e fora da fila ativa.
- Venda com contrato pendente: `sales.active` + `sale_contracts.pending`; identidade é estado separado e não prova assinatura.
- Assinatura comprovada: `sale_contracts.accepted`; cancelado não é aceite.
- Pagamento em processamento/divergente: estados de conciliação/pagamento e `unknown` de entrega exigem conferência, não baixa manual automática.
- Pagamento confirmado, acordo, estorno e quitação: `paid` em entrada/parcela/acordo conforme a origem; `agreements.completed` identifica acordo concluído; `cancelled` preserva o histórico sem representar pagamento.

## Riscos e perguntas abertas

- A ação “Atribuir a mim” pode remover o vínculo, pois não envia `user_id` e `null` é interpretado como remoção. Deve ser corrigida antes de qualquer operação individual.
- Atribuição automática depende de configuração global e balanceia entre vários operadores; não há evidência de resolução transacional do único administrador efetivo.
- A sequência limita a listagem a 300 e os IDs visitados a 50; é preciso definir paginação/continuidade para filas maiores.
- O atalho documentado/renderizado não coincide com o listener: decidir se o contrato é J/K ou Alt+Shift+J/K e atualizar fila, ajuda e testes juntos.
- `/operador/tv` ainda é página real, aparece na navegação/paleta e usa rotador; falta decidir se a remoção é apenas de menu ou redirecionamento autenticado, preservando a TV da loja.
- Várias páginas não repetem `requireOperator`/`requireOperatorPermission` em `page.tsx` (por exemplo análise, caixa, atendimentos, saúde e páginas de detalhe); confirmar a proteção no layout e nos componentes, sem inferir autorização do menu.
- Links para exportações/minutas não têm `page.tsx` correspondente na matriz; devem ser auditados como `route.ts`/dependências em etapa posterior.
- Nenhum build, teste, captura ou validação de sandbox foi executado nesta etapa; o inventário é leitura estática e não comprova comportamento em runtime.
