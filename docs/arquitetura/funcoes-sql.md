# Funções SQL por domínio

Gerado por `node scripts/sql-function-index.mjs` a partir de `supabase/baseline/schema.sql` (até `202612220559_keep_online_form_documents.sql`). Não edite à mão.

- **Definição vigente:** procure `CREATE FUNCTION schema.nome` na base consolidada.
- **Chamada pelo app:** arquivos de `src/` que usam `.rpc("nome")`. Vazio = chamada só pelo banco (gatilho, outra função, cron SQL) ou por `/api/v1` via outra função.
- **Última migration:** a mais recente que contém `create or replace function` dela; **versões** = quantas migrations a definiram.
- O domínio vem do nome da função (heurística); confira o corpo antes de concluir.

| Domínio | Funções | Chamadas pelo app |
|---|---:|---:|
| [Segurança, acesso e auditoria](#seguranca-acesso-e-auditoria) | 124 | 61 |
| [Antecipações e repasses](#antecipacoes-e-repasses) | 80 | 41 |
| [Cobrança, boletos e Pix](#cobranca-boletos-e-pix) | 267 | 136 |
| [Crédito e análise](#credito-e-analise) | 204 | 128 |
| [Vendas, contratos e catálogo](#vendas-contratos-e-catalogo) | 137 | 75 |
| [Clientes e atendimento](#clientes-e-atendimento) | 193 | 108 |
| [Lojas, unidades e rede](#lojas-unidades-e-rede) | 272 | 171 |
| [Relatórios e indicadores](#relatorios-e-indicadores) | 23 | 18 |
| [Plataforma, filas e rotinas](#plataforma-filas-e-rotinas) | 40 | 24 |
| [Outros](#outros) | 91 | 52 |
| **Total** | **1431** | **814** |

## Segurança, acesso e auditoria

| Função | Versões | Última migration | Chamada pelo app |
|---|---:|---|---|
| `private.access_review_scope` | 1 | `202611260431_periodic_access_reviews` | — |
| `private.alert_security_event` | 1 | `202611020054_wave8_compliance_controls` | — |
| `private.alert_sensitive_audit` | 3 | `202611040071_reverse_manual_payment` | — |
| `private.anonymize_customer` | — | — | `app/actions/compliance.ts` |
| `private.anonymize_customer_contact_history` | 1 | `202611060125_customer_contact_verification` | — |
| `private.anonymize_store_agenda_contacts` | 1 | `202611090142_store_agenda_contacts` | — |
| `private.anonymize_store_module_contacts` | 1 | `202611090130_store_modules` | — |
| `private.audit_admin_management` | 1 | `202611060121_admin_management_actions` | — |
| `private.audit_import_legal_basis` | 1 | `202611260418_import_job_storage` | — |
| `private.audit_unit_access` | 1 | `202611130186_multiple_units` | — |
| `private.bulk_import_access` | 1 | `202611270458_store_bulk_import` | — |
| `private.case_followup_anonymize` | 1 | `202611090132_case_followup` | — |
| `private.clear_repurchase_consents_on_identity_removal` | 1 | `202611260426_customer_repurchase_consent` | — |
| `private.close_pix_auto_operation_for_terminal_authorization` | 1 | `202611220250_pix_automatic_authorization_claims` | — |
| `private.current_store_access_terms` | 2 | `202611260463_scoped_operator_memberships` | — |
| `private.customer_agreement_pix_target_before_contract_consent` | — | — | — |
| `private.customer_installment_bundle_before_contract_consent` | — | — | — |
| `private.customer_installment_pix_target_before_contract_consent` | — | — | — |
| `private.customer_overview_before_entry_contract_consent` | — | — | — |
| `private.customer_sale_payoff_before_contract_consent` | — | — | — |
| `private.customer_self_export_before_repurchase_consent` | — | — | — |
| `private.customer_session_cpf` | 1 | `202611010038_customer_app` | — |
| `private.customer_session_recent_for_contract` | 1 | `202611260312_customer_contract_reconfirmation` | — |
| `private.document_retention_candidates` | 2 | `202611260301_application_approval_expiry` | — |
| `private.field_module_access` | 1 | `202611090131_customer_field_modules` | — |
| `private.field_native_module_access` | 1 | `202611090131_customer_field_modules` | — |
| `private.grant_unit_staff_access` | — | — | `app/actions/team.ts` |
| `private.guard_active_sale_pix_automatic_authorization` | 2 | `202611220243_installment_contract_consent_payments` | — |
| `private.guard_document_retention` | 1 | `202611060127_document_retention` | — |
| `private.link_store_retail_cash_session` | 1 | `202611260409_store_cash_register` | — |
| `private.log_lgpd_management` | 1 | `202611060121_admin_management_actions` | — |
| `private.manual_writeoff_authorized` | 1 | `202611260321_manual_writeoff_step_up` | — |
| `private.mfa_satisfied` | 6 | `202611260467_preserve_store_owner_mfa` | — |
| `private.monthly_factor` | 1 | `202611010041_operator_panel_features` | — |
| `private.operator_can` | 1 | `202611010025_operator_roles` | — |
| `private.operator_can_read_credit_documents` | 1 | `202611260462_operator_credit_file_boundary` | — |
| `private.portal_agreement_pix_target_before_contract_consent` | — | — | — |
| `private.portal_installment_pix_target_before_contract_consent` | — | — | — |
| `private.portal_view_before_entry_contract_consent` | — | — | — |
| `private.product_event_store_role` | 1 | `202611270438_credit_product_events` | — |
| `private.recent_mfa` | 1 | `202611260307_data_export_audit` | — |
| `private.record_store_access_terms_identity` | 1 | `202611260366_responsibility_access_terms` | — |
| `private.retention_charge_cpf` | 1 | `202611060127_document_retention` | — |
| `private.retention_customer_protected` | 1 | `202611060127_document_retention` | — |
| `private.retention_last_activity` | 1 | `202611060127_document_retention` | — |
| `private.retention_row_cpf` | 1 | `202611060127_document_retention` | — |
| `private.retention_storage_cpf` | 1 | `202611060127_document_retention` | — |
| `private.revoke_unit_staff_access` | — | — | `app/actions/team.ts` |
| `private.serialize_customer_session_creation` | 1 | `202611060125_customer_contact_verification` | — |
| `private.set_store_staff_permissions` | — | — | `app/actions/team.ts` |
| `private.store_account_requires_mfa` | 1 | `202611260311_mandatory_store_owner_mfa` | — |
| `private.store_can` | 4 | `202611250275_store_staff_capabilities` | — |
| `private.store_module_access` | 1 | `202611250275_store_staff_capabilities` | — |
| `private.store_modules_access` | 1 | `202611090130_store_modules` | — |
| `private.unit_role` | 2 | `202611250274_store_network_access` | — |
| `private.unit_staff_role` | 1 | `202611130189_unit_overview_team` | — |
| `private.valid_staff_permissions` | 2 | `202611260419_store_product_import` | — |
| `public.accept_store_access_terms` | 1 | `202611260366_responsibility_access_terms` | `app/actions/store-access-terms.ts` |
| `public.access_review_status` | 1 | `202611260431_periodic_access_reviews` | `lib/access-review.ts` |
| `public.access_store_terms_representation` | 1 | `202611260330_store_terms_representation` | `app/api/operador/lojas/poderes/[id]/route.ts` |
| `public.anonymize_customer` | 2 | `202611060122_customer_organization_actions` | `app/actions/compliance.ts` |
| `public.application_document_access` | 5 | `202612160546_credcompras_name` | `lib/operator/load-application.ts`, `lib/store/load-application.ts` |
| `public.approve_document_retention_batch` | 1 | `202611060127_document_retention` | `app/actions/document-retention.ts` |
| `public.attach_pix_automatic_entry_authorization` | 1 | `202611210215_entry_pix_writeoff_serialization` | `lib/bank/pix-automatic.ts` |
| `public.audit_bureau_consultation_access` | 2 | `202611250275_store_staff_capabilities` | — |
| `public.audit_bureau_consultation_access_v2` | 2 | `202611250275_store_staff_capabilities` | — |
| `public.audit_customer_contract_access` | 1 | `202611220245_customer_contract_pdf_access_audit` | `app/api/cliente/contrato/[saleId]/route.ts`, `app/c/[token]/contrato/route.ts` |
| `public.audit_document_access` | 3 | `202611260462_operator_credit_file_boundary` | `app/api/documentos/[id]/route.ts` |
| `public.audit_sale_contract_access` | 4 | `202612180547_contract_access_audit_dedupe` | — |
| `public.audit_store_signup_document_access` | 2 | `202611050110_store_signup_document_retention` | `app/api/operador/cadastros/[id]/cartao-cnpj/route.ts` |
| `public.authorize_customer_contact_recovery` | 1 | `202611060125_customer_contact_verification` | `app/actions/customer-contacts.ts` |
| `public.authorize_manual_payment_writeoff` | 3 | `202611260343_dual_manual_payment_writeoff` | `lib/bank/manual-writeoff.ts` |
| `public.authorize_operator_function_audit_document` | 1 | `202611260464_scoped_operator_workspaces` | `app/api/operador/auditoria/documento/[id]/route.ts` |
| `public.authorize_store_api_request` | 1 | `202611270440_store_api_auth` | `lib/store/api-auth.ts` |
| `public.claim_document_retention` | 1 | `202611060127_document_retention` | `lib/retention/worker.ts` |
| `public.claim_network_password_reset` | 1 | `202612080537_network_staff_admin` | `app/actions/network-team.ts` |
| `public.configure_document_retention` | 1 | `202611060127_document_retention` | `app/actions/document-retention.ts` |
| `public.consume_customer_login_origin` | 3 | `202611260304_public_application_rate_limits` | `lib/customer/request-origin.ts` |
| `public.correct_lgpd_request` | 1 | `202611060121_admin_management_actions` | `app/actions/admin-management.ts` |
| `public.create_upload_session` | 2 | `202611250275_store_staff_capabilities` | `app/actions/flow.ts` |
| `public.customer_attachment_access` | 2 | `202611060127_document_retention` | `app/api/cliente/anexo/[id]/route.ts` |
| `public.customer_lgpd_request` | 1 | `202611020054_wave8_compliance_controls` | — |
| `public.customer_lgpd_requests` | 1 | `202611020054_wave8_compliance_controls` | — |
| `public.customer_login_contacts` | 2 | `202611260440_optional_customer_email` | `app/api/cliente/codigo/route.ts`, `app/api/cliente/entrar/route.ts`, `app/api/cliente/link/route.ts` |
| `public.customer_registration_session` | 1 | `202611260283_customer_registration` | — |
| `public.customer_repurchase_consents` | 1 | `202611260426_customer_repurchase_consent` | — |
| `public.customer_session_lifetime` | 1 | `202611040097_ux_customer` | `lib/customer/session.ts` |
| `public.customer_session_revoke` | 1 | `202611040097_ux_customer` | — |
| `public.customer_sessions_list` | 2 | `202611040097_ux_customer` | — |
| `public.customer_set_repurchase_consent` | 1 | `202611260426_customer_repurchase_consent` | — |
| `public.document_retention_preview` | 1 | `202611060127_document_retention` | `app/operador/configuracoes/documentos/page.tsx` |
| `public.end_network_staff_sessions` | 1 | `202612080537_network_staff_admin` | `app/actions/network-team.ts` |
| `public.end_user_sessions` | 2 | `202611210226_primary_store_team_admin` | `app/actions/compliance.ts`, `app/actions/team.ts` |
| `public.finish_document_retention` | 1 | `202611060127_document_retention` | `lib/retention/worker.ts` |
| `public.grant_branch_access` | 2 | `202611120176_staff_permissions` | `app/actions/wave6.ts` |
| `public.grant_unit_staff_access` | 3 | `202611260316_store_team_step_up` | `app/actions/team.ts` |
| `public.mfa_message_target` | 1 | `202611110161_mfa_message_channel` | `app/api/webhooks/auth-sms/route.ts` |
| `public.notify_lgpd_due` | 1 | `202611020054_wave8_compliance_controls` | `app/api/cron/notificacoes/route.ts` |
| `public.operator_function_audit` | 1 | `202611260464_scoped_operator_workspaces` | `app/operador/funcoes/page.tsx` |
| `public.operator_mfa_required` | 3 | `202611260463_scoped_operator_memberships` | `app/actions/field.ts`, `app/actions/operator-team.ts`, `app/actions/stores.ts` +1 |
| `public.passkey_login` | 1 | `202611010051_profiles_branches_passkeys` | `app/api/cliente/biometria/route.ts` |
| `public.passkey_login_challenge` | 1 | `202611010051_profiles_branches_passkeys` | `app/api/cliente/biometria/route.ts` |
| `public.read_audited_sale_contract` | 1 | `202611280509_audited_sale_contract_fields` | `app/actions/store-tools.ts`, `app/api/contratos/[saleId]/route.ts`, `lib/operator/load-application.ts` +1 |
| `public.record_access_review` | 1 | `202611260431_periodic_access_reviews` | `app/actions/access-review.ts` |
| `public.register_upload_session_file` | 3 | `202612220558_online_form_application_conversion` | `app/api/enviar/[token]/route.ts` |
| `public.reset_user_mfa` | 1 | `202611010029_panel_improvements` | `app/actions/improvements.ts` |
| `public.revoke_branch_access` | 1 | `202611010051_profiles_branches_passkeys` | `app/actions/wave6.ts` |
| `public.revoke_unit_staff_access` | 3 | `202611260316_store_team_step_up` | `app/actions/team.ts` |
| `public.save_delegated_branch_staff_permissions` | 1 | `202611260415_delegate_branch_team` | `app/actions/branch-team.ts` |
| `public.set_operator_access` | 2 | `202611260313_operator_finance_access_step_up` | `app/actions/operator-team.ts` |
| `public.set_operator_function_access` | 1 | `202611260463_scoped_operator_memberships` | `app/operador/equipe/funcoes/actions.ts` |
| `public.set_store_staff_permissions` | 3 | `202611260316_store_team_step_up` | `app/actions/team.ts` |
| `public.start_customer_login` | 4 | `202611260308_customer_daily_code_attempts` | `app/api/cliente/codigo/route.ts` |
| `public.start_customer_login_link` | 2 | `202611050112_customer_login_rate_limit_lock` | `app/api/cliente/link/route.ts` |
| `public.store_access_terms_context` | 1 | `202611260366_responsibility_access_terms` | `app/entrar/termo-de-acesso/page.tsx` |
| `public.store_access_terms_required` | 1 | `202611260366_responsibility_access_terms` | `lib/auth/access.ts` |
| `public.store_member_access` | 2 | `202611280511_review_followups` | `app/actions/team.ts`, `app/loja/equipe/page.tsx` |
| `public.store_network_fee_pix_access` | 1 | `202611280484_store_fee_batch_reservation` | `app/unidades/network-overview.tsx` |
| `public.store_owner_mfa_required` | 1 | `202611260311_mandatory_store_owner_mfa` | `app/actions/account-security.ts`, `app/entrar/ativar/page.tsx`, `lib/auth/access.ts` |
| `public.unit_linked_access` | 1 | `202611130188_unit_linked_access` | `app/loja/equipe/page.tsx` |
| `public.upload_session_info` | 2 | `202611260280_field_company_intake` | `app/api/enviar/[token]/route.ts`, `app/rua/nova/page.tsx` |
| `public.user_recent_sessions` | 1 | `202611010029_panel_improvements` | `app/operador/equipe/page.tsx`, `app/operador/seguranca/page.tsx` |
| `public.verify_customer_login` | 2 | `202611260308_customer_daily_code_attempts` | `app/api/cliente/entrar/route.ts` |
| `public.verify_customer_login_link` | 1 | `202611040097_ux_customer` | `app/api/cliente/link/route.ts` |

## Antecipações e repasses

| Função | Versões | Última migration | Chamada pelo app |
|---|---:|---|---|
| `private.advance_after_contract` | 1 | `202611100153_store_advance` | — |
| `private.advance_after_entry` | 1 | `202611100153_store_advance` | — |
| `private.apply_payout_batch_status` | 1 | `202611040094_ux_payments` | — |
| `private.apply_store_advance_approval` | 1 | `202611270457_advance_second_approval_batch` | — |
| `private.block_payout_during_sale_cancellation` | 1 | `202611220241_sale_cancellation_asaas_guard` | — |
| `private.cancel_advance_with_sale` | 1 | `202611100153_store_advance` | — |
| `private.cancel_unsent_payouts` | 2 | `202611130184_audit_fixes` | — |
| `private.capture_advance_destination` | 1 | `202611280505_auto_approve_store_advances` | — |
| `private.create_sale_advance` | 2 | `202611280504_advance_payout_schedule` | — |
| `private.customer_transfer_matrix` | 1 | `202611260414_network_customer_transfer` | — |
| `private.freeze_asaas_transfer_fee` | 1 | `202611090129_operator_modules` | — |
| `private.guard_imei_stock_transfer` | 1 | `202612100544_cellular_imei_reservations` | — |
| `private.guard_payout_dispute_workflow` | 1 | `202611260405_payout_disputes` | — |
| `private.net_payout_cents` | 1 | `202610310010_commission_and_monthly_fee` | — |
| `private.notice_payout_completed` | 1 | `202611040094_ux_payments` | — |
| `private.notify_payout` | 1 | `202611010024_notification_center` | — |
| `private.notify_payout_destination` | 1 | `202611010029_panel_improvements` | — |
| `private.payout_search_data` | 3 | `202611250275_store_staff_capabilities` | — |
| `private.preserve_asaas_transfer_end_to_end` | 1 | `202611260406_asaas_payout_receipts` | — |
| `private.propagate_parent_payout_destination` | 1 | `202611170201_branch_store_commerce_invites` | — |
| `private.recheck_retried_advance_approval` | 2 | `202611280505_auto_approve_store_advances` | — |
| `private.require_verified_store_payout_for_sale` | 1 | `202611260390_store_onboarding_payout_gate` | — |
| `private.set_initial_store_payout_destination` | — | — | — |
| `private.skip_payouts_of_advance_sales` | 1 | `202611100153_store_advance` | — |
| `private.store_advance_snapshot` | 1 | `202611270457_advance_second_approval_batch` | — |
| `private.store_payout_identity_verified` | 1 | `202611260390_store_onboarding_payout_gate` | — |
| `private.store_payout_receipts` | 1 | `202611260406_asaas_payout_receipts` | — |
| `private.store_payout_sendable` | 1 | `202611280504_advance_payout_schedule` | — |
| `private.store_payout_statement_rows` | 2 | `202611280504_advance_payout_schedule` | — |
| `private.store_payout_verification_required` | 1 | `202611260390_store_onboarding_payout_gate` | `app/loja/solicitacoes/[id]/venda/page.tsx` |
| `private.stuck_payout_snapshot` | 1 | `202611260296_stuck_asaas_payout_recovery` | — |
| `private.sync_branch_payout_destination` | 1 | `202611170201_branch_store_commerce_invites` | — |
| `private.transfer_stock_move` | 1 | `202611280513_network_stock_transfers` | — |
| `public.approve_store_advance` | 5 | `202611270457_advance_second_approval_batch` | `app/actions/payments.ts` |
| `public.approve_store_advance_batch` | 1 | `202611270457_advance_second_approval_batch` | `app/actions/advance-batch.ts` |
| `public.attach_recovered_asaas_transfer` | 1 | `202611090128_asaas_billing` | `lib/bank/asaas-webhook.ts` |
| `public.claim_automatic_store_advances` | 1 | `202611280505_auto_approve_store_advances` | `app/api/cron/repasses/route.ts` |
| `public.claim_payout_notices` | 1 | `202611040094_ux_payments` | `lib/push/send.ts` |
| `public.claim_store_payout_batches` | 4 | `202611280504_advance_payout_schedule` | `app/api/cron/repasses/route.ts` |
| `public.claim_store_payouts` | 6 | `202611280504_advance_payout_schedule` | `app/api/cron/repasses/route.ts` |
| `public.create_stock_transfer` | 1 | `202611280513_network_stock_transfers` | `app/actions/network-stock.ts` |
| `public.customer_network_transfers` | 1 | `202611260414_network_customer_transfer` | — |
| `public.finish_stock_transfer` | 1 | `202611280513_network_stock_transfers` | `app/actions/network-stock.ts` |
| `public.finish_store_customer_transfer` | 1 | `202611260414_network_customer_transfer` | `app/actions/customer-network-transfer.ts` |
| `public.finish_store_payout` | 2 | `202610310015_audit_fixes` | `app/api/cron/repasses/route.ts` |
| `public.finish_store_payout_batch` | 1 | `202611040094_ux_payments` | `app/api/cron/repasses/route.ts` |
| `public.inspect_stuck_asaas_payout` | 2 | `202611260320_reconciliation_step_up` | `app/actions/reconciliation-resolution.ts` |
| `public.matrix_branch_payout_preview` | 1 | `202611260412_matrix_branch_requests` | `app/operador/lojas/cadastros/[id]/page.tsx`, `app/unidades/nova/page.tsx` |
| `public.open_payout_dispute` | 1 | `202611260405_payout_disputes` | `app/actions/operations.ts` |
| `public.operator_advance_queue` | 1 | `202611130187_operator_advance_queue` | `lib/operator/payouts.ts` |
| `public.operator_payout_page` | 2 | `202611260370_operator_export_permissions` | `lib/operator/payouts.ts` |
| `public.payout_monthly` | 1 | `202611040084_operator_wave` | — |
| `public.payout_status_summary` | 1 | `202611040084_operator_wave` | `app/operador/financeiro/page.tsx`, `app/operador/repasses/page.tsx` |
| `public.payout_summary` | 3 | `202611250275_store_staff_capabilities` | `app/loja/financeiro/page.tsx`, `lib/store/load-home.ts`, `lib/store/load-payout-dashboard.ts` |
| `public.pending_advance_approvals` | 1 | `202611260335_dual_advance_approval` | — |
| `public.reconcile_stuck_asaas_payout` | 1 | `202611260296_stuck_asaas_payout_recovery` | `app/actions/reconciliation-resolution.ts` |
| `public.reconcile_stuck_asaas_payout_with_receipt` | 1 | `202611260406_asaas_payout_receipts` | `app/actions/reconciliation-resolution.ts` |
| `public.record_payout_event` | 3 | `202611040094_ux_payments` | `lib/bank/asaas-webhook.ts` |
| `public.request_store_customer_transfer` | 1 | `202611260414_network_customer_transfer` | `app/actions/customer-network-transfer.ts` |
| `public.respond_customer_network_transfer` | 1 | `202611260414_network_customer_transfer` | — |
| `public.retry_failed_payouts` | 1 | `202611010029_panel_improvements` | `app/actions/improvements.ts` |
| `public.retry_store_payout` | 6 | `202611280505_auto_approve_store_advances` | `app/actions/payments.ts` |
| `public.review_store_advance_batch` | 1 | `202611270457_advance_second_approval_batch` | `app/operador/repasses/page.tsx` |
| `public.set_payout_auto_limit` | 1 | `202611280505_auto_approve_store_advances` | `app/actions/ux-payments.ts` |
| `public.set_payout_batching` | 1 | `202611040094_ux_payments` | `app/actions/ux-payments.ts` |
| `public.set_store_payout_destination` | 5 | `202611260400_store_pix_change` | `app/actions/payments.ts`, `app/actions/store-signup.ts` |
| `public.store_customer_transfer_options` | 1 | `202611260414_network_customer_transfer` | `components/store/customer-network-transfer.tsx` |
| `public.store_expected_payout` | 3 | `202611250275_store_staff_capabilities` | — |
| `public.store_network_transfers` | 1 | `202611280513_network_stock_transfers` | `app/unidades/estoque/page.tsx` |
| `public.store_payout_account` | 1 | `202611250275_store_staff_capabilities` | `app/loja/repasses/conta/page.tsx`, `lib/operator/load-store.ts`, `lib/operator/payouts.ts` +2 |
| `public.store_payout_by_customer` | 1 | `202611040081_store_wave` | — |
| `public.store_payout_calendar` | 2 | `202611280504_advance_payout_schedule` | `lib/store/load-payout-dashboard.ts` |
| `public.store_payout_credit_page` | 1 | `202611280488_store_payout_calendar` | `lib/store/load-payout-dashboard.ts` |
| `public.store_payout_page` | 1 | `202611100149_payout_search_paging` | — |
| `public.store_payout_receipt` | 1 | `202611260406_asaas_payout_receipts` | `app/loja/repasses/[id]/comprovante/route.ts` |
| `public.store_payout_receipt_ids` | 1 | `202611260406_asaas_payout_receipts` | `lib/store/load-payout-dashboard.ts` |
| `public.store_payout_statement` | 1 | `202611260408_store_payout_statement` | `lib/queries/payouts.ts` |
| `public.store_payout_statement_export` | 1 | `202611260408_store_payout_statement` | `lib/queries/payouts.ts` |
| `public.store_payout_verification_required` | 1 | `202611260390_store_onboarding_payout_gate` | `app/loja/solicitacoes/[id]/venda/page.tsx` |
| `public.transfer_application` | 2 | `202611280511_review_followups` | `app/actions/wave2.ts` |

## Cobrança, boletos e Pix

| Função | Versões | Última migration | Chamada pelo app |
|---|---:|---|---|
| `private.agreement_cancellation_charge_ids` | 1 | `202611270476_agreement_cancellation_asaas` | `lib/bank/agreement-boletos.ts` |
| `private.agreement_installment_numbers` | 1 | `202611260300_agreement_boleto_cancellation` | — |
| `private.agreement_offer_quote` | 2 | `202611260322_sale_contract_late_rates` | — |
| `private.agreement_payment_blocked` | 1 | `202611260300_agreement_boleto_cancellation` | — |
| `private.apply_bank_payment` | 3 | `202611280484_store_fee_batch_reservation` | — |
| `private.asaas_dispute_resolved` | 1 | `202611260341_asaas_refund_reconciliation` | — |
| `private.asaas_refund_closing` | 1 | `202611260342_asaas_refund_monthly_closing` | — |
| `private.automatic_collection_open` | 2 | `202611260375_automatic_collection_calendar` | — |
| `private.block_installment_creation_during_agreement` | 1 | `202611260300_agreement_boleto_cancellation` | — |
| `private.block_sale_cancellation_with_active_asaas_charges` | 1 | `202611220241_sale_cancellation_asaas_guard` | — |
| `private.cancel_agreement_core` | — | — | — |
| `private.cancel_agreement_installment_reminders` | 1 | `202611010023_agreement_reminders` | — |
| `private.cancel_agreements_with_sale` | 1 | `202611010022_agreements` | — |
| `private.cancel_installment_base` | — | — | — |
| `private.capture_store_webhook` | 2 | `202611300526_store_webhook_overdue_boleto` | — |
| `private.charge_target_sale` | 1 | `202611250273_company_charge_payer` | — |
| `private.check_agreement_discount` | 1 | `202611020054_wave8_compliance_controls` | — |
| `private.collection_effective_due_on` | 1 | `202611260297_collection_business_days` | — |
| `private.company_payment_allowed` | 1 | `202611250273_company_charge_payer` | — |
| `private.contract_late_rates` | 1 | `202611260322_sale_contract_late_rates` | — |
| `private.customer_agreement_pix_target_before_manual_boleto` | — | — | — |
| `private.customer_agreement_pix_target_before_proof_reconciliation` | 1 | `202611260322_sale_contract_late_rates` | — |
| `private.customer_installment_pix_target_before_proof_reconciliation` | 1 | `202611260322_sale_contract_late_rates` | — |
| `private.customer_overview_before_contract_payment_gate` | — | — | — |
| `private.customer_overview_before_payment_proof_reconciliation` | 2 | `202611280507_customer_payment_breakdown` | — |
| `private.customer_payment_proof_pending` | 1 | `202611220238_customer_payment_proof_partial_reconciliation` | — |
| `private.customer_sale_payoff_before_proof_reconciliation` | — | — | — |
| `private.enforce_installment_limit` | 1 | `202611040070_installment_limits` | — |
| `private.enqueue_store_webhook` | 1 | `202611270460_store_webhook_outbox` | — |
| `private.guard_active_sale_asaas_operation` | 3 | `202611270476_agreement_cancellation_asaas` | — |
| `private.guard_company_asaas_claim` | 1 | `202611250273_company_charge_payer` | — |
| `private.guard_company_boleto_attachment` | 1 | `202611250273_company_charge_payer` | — |
| `private.guard_customer_payment_creation_contract` | 1 | `202611220243_installment_contract_consent_payments` | — |
| `private.guard_customer_payment_proof` | 3 | `202611210225_customer_payment_proof_cancellation` | — |
| `private.guard_new_customer_charge_during_proof` | 2 | `202611210225_customer_payment_proof_cancellation` | — |
| `private.guard_payment_creation_during_proof` | 2 | `202611210225_customer_payment_proof_cancellation` | — |
| `private.guard_sale_contract_asaas_operation` | 1 | `202611220243_installment_contract_consent_payments` | — |
| `private.guard_store_fee_batch_asaas_claim` | 1 | `202611280484_store_fee_batch_reservation` | — |
| `private.immutable_bank_charge` | 1 | `202611060123_payment_completion` | — |
| `private.installment_blocks_consolidated_payment` | 1 | `202611260294_consolidated_pix_replaces_asaas_boletos` | — |
| `private.installment_bundle_eligible` | 2 | `202611260294_consolidated_pix_replaces_asaas_boletos` | — |
| `private.installment_cancellation_charge_ids` | 2 | `202611260402_automatic_installment_cancellation` | — |
| `private.installment_principal_cents` | 1 | `202610310006_bank_payments_and_payouts` | — |
| `private.installment_principal_range` | 2 | `202611260340_asaas_installment_refunds` | — |
| `private.installment_tracked_boleto` | 1 | `202611260294_consolidated_pix_replaces_asaas_boletos` | — |
| `private.invalidate_manual_payment_pix_unchecked` | — | — | — |
| `private.issue_payment_link` | 2 | `202611220243_installment_contract_consent_payments` | — |
| `private.late_charges_cents` | 3 | `202611260322_sale_contract_late_rates` | — |
| `private.link_automatic_pix_installment` | 1 | `202611260385_link_automatic_pix_installment` | — |
| `private.lock_agreement_cancellation` | 1 | `202611270476_agreement_cancellation_asaas` | — |
| `private.manual_payment_snapshot` | 1 | `202611260343_dual_manual_payment_writeoff` | — |
| `private.mark_agreement_installment_paid_before_dual` | — | — | — |
| `private.mark_installment_paid_before_dual` | — | — | — |
| `private.monthly_closing_before_asaas_refunds` | — | — | — |
| `private.monthly_closing_by_store_before_asaas_refunds` | — | — | — |
| `private.needs_automatic_entry_charge` | 1 | `202611250267_entry_and_webhook_reconciliation` | — |
| `private.network_fee_pix_enabled` | 1 | `202611280484_store_fee_batch_reservation` | — |
| `private.notify_agreement` | 1 | `202611010024_notification_center` | — |
| `private.notify_payment_review` | 1 | `202611010024_notification_center` | — |
| `private.pay_link_agreement_pix_target_before_manual_boleto` | — | — | — |
| `private.pay_link_agreement_pix_target_before_proof_reconciliation` | 1 | `202611260322_sale_contract_late_rates` | — |
| `private.pay_link_installment_pix_target_before_proof_reconciliation` | 1 | `202611260322_sale_contract_late_rates` | — |
| `private.payment_link_sale` | 2 | `202611220243_installment_contract_consent_payments` | — |
| `private.portal_agreement_pix_target_before_manual_boleto` | — | — | — |
| `private.portal_agreement_pix_target_before_proof_reconciliation` | 1 | `202611260322_sale_contract_late_rates` | — |
| `private.portal_installment_pix_target_before_proof_reconciliation` | 1 | `202611260322_sale_contract_late_rates` | — |
| `private.portal_view_before_contract_payment_gate` | — | — | — |
| `private.queue_payment_receipt` | 1 | `202611010033_requested_docs_receipts_upload_verify` | — |
| `private.reconciliation_items_before_asaas_refunds` | 1 | `202611280484_store_fee_batch_reservation` | — |
| `private.record_customer_payoff_paid_product_event` | 2 | `202611270468_customer_payoff_metric_isolation` | — |
| `private.record_data_export_before_batch_billing` | — | — | — |
| `private.record_manual_payment` | 1 | `202611260343_dual_manual_payment_writeoff` | — |
| `private.remember_bank_charge` | 1 | `202611060123_payment_completion` | — |
| `private.remember_store_fee_batch_charge` | 1 | `202611280484_store_fee_batch_reservation` | — |
| `private.require_asaas_dispute_outcome` | 1 | `202611260341_asaas_refund_reconciliation` | — |
| `private.require_store_webhook_admin` | 1 | `202611270460_store_webhook_outbox` | — |
| `private.reserve_entry_payment_core` | — | — | — |
| `private.reserve_installment_cancellation_base` | — | — | — |
| `private.reserve_manual_payment_writeoff_before_manual_boleto_guard` | 1 | `202611260322_sale_contract_late_rates` | — |
| `private.reserve_manual_payment_writeoff_unchecked` | 1 | `202611220236_manual_installment_boleto_writeoff_guard` | — |
| `private.reserved_installment_boleto_ids` | 1 | `202611260294_consolidated_pix_replaces_asaas_boletos` | — |
| `private.sale_contract_payment_allowed` | 1 | `202611220243_installment_contract_consent_payments` | — |
| `private.sale_payoff_items` | 3 | `202611260341_asaas_refund_reconciliation` | — |
| `private.schedule_agreement_due_reminders` | 1 | `202611010023_agreement_reminders` | — |
| `private.set_agreement_max_discount` | — | — | `app/actions/compliance.ts` |
| `private.set_collection_policy` | — | — | `app/actions/fees.ts` |
| `private.set_default_payment_rates` | — | — | `app/actions/stores.ts` |
| `private.set_store_billing_start` | 1 | `202610310015_audit_fixes` | — |
| `private.settle_agreement_installment_pix` | 2 | `202611060123_payment_completion` | — |
| `private.settle_installment` | 3 | `202611040071_reverse_manual_payment` | — |
| `private.settle_installment_bundle` | 1 | `202611040094_ux_payments` | — |
| `private.settle_sale_payoff` | 1 | `202611040075_early_payoff` | — |
| `private.snapshot_contract_late_rates` | 1 | `202611260322_sale_contract_late_rates` | — |
| `private.store_billing_start` | 1 | `202610310012_trial_setup_and_anniversary_fees` | — |
| `private.store_max_installments` | 1 | `202611040070_installment_limits` | — |
| `private.store_pix_change_hold_until` | 1 | `202611260400_store_pix_change` | — |
| `private.store_pix_change_snapshot` | 1 | `202611260400_store_pix_change` | — |
| `private.store_pix_change_status` | 1 | `202611260400_store_pix_change` | `app/loja/repasses/conta/page.tsx` |
| `private.store_pix_holder_document` | 1 | `202611260400_store_pix_change` | — |
| `private.store_pix_protected_terms` | 1 | `202611260400_store_pix_change` | — |
| `private.track_bank_charge` | 1 | `202611060123_payment_completion` | — |
| `public.activate_store_pix_change` | 1 | `202611260400_store_pix_change` | `app/actions/store-pix-change.ts` |
| `public.agreement_cancellation_charge_ids` | 1 | `202611270476_agreement_cancellation_asaas` | `lib/bank/agreement-boletos.ts` |
| `public.agreement_installments_to_issue` | 3 | `202611270481_boleto_and_bureau_queue_depth` | `lib/bank/boleto-charge.ts` |
| `public.approve_store_pix_change` | 1 | `202611260400_store_pix_change` | `app/actions/store-pix-change.ts` |
| `public.asaas_refund_case` | 1 | `202611260340_asaas_installment_refunds` | `app/actions/reconciliation-resolution.ts` |
| `public.attach_agreement_installment_charge` | 1 | `202611040087_customer_wave` | — |
| `public.attach_asaas_boleto` | 2 | `202611160205_payment_creation_claims` | — |
| `public.attach_automatic_pix_fallback` | 1 | `202611260387_automatic_pix_fallback` | `lib/bank/pix-automatic-fallback.ts` |
| `public.attach_customer_app_sale_payoff_charge` | 2 | `202611270468_customer_payoff_metric_isolation` | `lib/bank/payoff-charge.ts` |
| `public.attach_entry_charge` | 3 | `202611100154_entry_payment_methods` | — |
| `public.attach_installment_bundle_charge` | 3 | `202611260294_consolidated_pix_replaces_asaas_boletos` | — |
| `public.attach_installment_charge` | 2 | `202611160203_customer_payment_exclusivity` | — |
| `public.attach_pix_automatic_entry_payment` | 1 | `202611100157_pix_automatic_entry` | `lib/bank/asaas-webhook.ts` |
| `public.attach_reserved_asaas_boleto` | 1 | `202611160205_payment_creation_claims` | — |
| `public.attach_reserved_entry_charge` | 1 | `202611210215_entry_pix_writeoff_serialization` | `lib/bank/entry-charge.ts` |
| `public.attach_reserved_installment_bundle_charge` | 1 | `202611160205_payment_creation_claims` | `lib/bank/bundle-charge.ts` |
| `public.attach_reserved_installment_pix` | 1 | `202611160205_payment_creation_claims` | — |
| `public.attach_reserved_sale_payoff_charge` | 1 | `202611160205_payment_creation_claims` | `lib/bank/payoff-charge.ts` |
| `public.attach_sale_payoff_charge` | 3 | `202611260294_consolidated_pix_replaces_asaas_boletos` | — |
| `public.attach_store_credit_topup_charge` | 1 | `202611040068_credit_bureau` | `lib/bank/store-credit-charge.ts` |
| `public.attach_store_fee_batch_pix` | 1 | `202611280484_store_fee_batch_reservation` | `lib/bank/store-fee-batch.ts` |
| `public.attach_store_fee_charge` | 2 | `202610310015_audit_fixes` | `lib/bank/store-fee-charge.ts` |
| `public.automatic_entry_charges_to_issue` | 1 | `202611250267_entry_and_webhook_reconciliation` | `lib/bank/entry-charge.ts` |
| `public.begin_message_template_test` | 1 | `202611120180_chat_attachments_and_tools` | `app/actions/message-test.ts` |
| `public.billing_summary` | 2 | `202611250275_store_staff_capabilities` | `app/operador/cobrancas/lote/page.tsx`, `app/operador/cobrancas/page.tsx`, `app/operador/tv/page.tsx` |
| `public.cancel_agreement` | 3 | `202611270476_agreement_cancellation_asaas` | `app/actions/agreements.ts` |
| `public.cancel_installment` | 4 | `202611260402_automatic_installment_cancellation` | `app/actions/cancellations.ts` |
| `public.carnet_installments_to_issue` | 4 | `202611270481_boleto_and_bureau_queue_depth` | `lib/bank/boleto-charge.ts` |
| `public.case_followup_renegotiation` | 1 | `202611090132_case_followup` | `app/operador/renegociacoes/[id]/page.tsx` |
| `public.change_collection_promise` | 1 | `202611060120_financial_management_actions` | — |
| `public.charge_payer_context` | 2 | `202611280484_store_fee_batch_reservation` | `lib/bank/asaas.ts` |
| `public.claim_asaas_operation` | 5 | `202611260294_consolidated_pix_replaces_asaas_boletos` | `lib/bank/asaas.ts`, `lib/bank/pix-automatic.ts` |
| `public.claim_asaas_webhook_retry` | 2 | `202611260320_reconciliation_step_up` | `app/actions/reconciliation-resolution.ts` |
| `public.claim_asaas_webhooks` | 1 | `202611260434_asaas_webhook_queue` | `app/api/cron/asaas-webhooks/route.ts` |
| `public.claim_collection_send` | 2 | `202611260355_collection_contact_preferences` | `app/actions/collection-send.ts` |
| `public.claim_initial_asaas_entry` | 1 | `202611250267_entry_and_webhook_reconciliation` | `lib/bank/asaas.ts` |
| `public.claim_payment_receipts` | 3 | `202611290520_payment_receipt_coupon` | `app/api/cron/notificacoes/route.ts` |
| `public.claim_store_pix_change_notice` | 1 | `202611260401_store_pix_change_notices` | `lib/bank/store-pix-change.ts` |
| `public.claim_store_webhooks` | 1 | `202611270460_store_webhook_outbox` | `app/api/cron/webhooks-lojas/route.ts` |
| `public.close_collection_promise` | 1 | `202611040064_operator_edit_undo` | `app/actions/operator-edits.ts` |
| `public.collection_notice_identity` | 1 | `202611260374_collection_notice_identity` | `lib/messages/collection-contact.ts` |
| `public.collection_policy_calendar` | 1 | `202611260297_collection_business_days` | `app/actions/collection-send.ts`, `app/api/cron/notificacoes/route.ts`, `app/operador/cobranca-hoje/page.tsx` +7 |
| `public.collection_queue_today` | 2 | `202611040094_ux_payments` | `app/actions/collection-send.ts`, `app/operador/cobranca-hoje/page.tsx` |
| `public.collection_recovery` | 1 | `202611010046_wave3_improvements` | `app/operador/indicadores/page.tsx` |
| `public.complete_customer_payment_proof` | 1 | `202611210225_customer_payment_proof_cancellation` | `lib/bank/payment-proof.ts` |
| `public.complete_installment_pix` | 4 | `202611250269_public_payment_link_proof_pause` | `lib/bank/installment-charge.ts` |
| `public.confirm_agreement_proposal` | 3 | `202611260300_agreement_boleto_cancellation` | `app/actions/wave2.ts` |
| `public.confirm_store_pix_change_verification` | 1 | `202611260400_store_pix_change` | `lib/bank/store-pix-change.ts` |
| `public.contest_store_pix_change` | 1 | `202611260400_store_pix_change` | `app/actions/store-pix-change.ts` |
| `public.correct_open_boleto` | 1 | `202611060120_financial_management_actions` | — |
| `public.create_agreement` | 5 | `202611260322_sale_contract_late_rates` | `app/actions/agreements.ts` |
| `public.create_agreement_proposal` | 3 | `202611260322_sale_contract_late_rates` | `app/actions/agreements.ts` |
| `public.customer_agreement_offers` | 1 | `202611040094_ux_payments` | — |
| `public.customer_agreement_pix_target` | 4 | `202611230260_installment_pix_manual_boleto_guard` | — |
| `public.customer_agreement_proposals` | 1 | `202611010044_wave2_improvements` | — |
| `public.customer_answer_agreement_proposal` | 1 | `202611010044_wave2_improvements` | — |
| `public.customer_boleto_pix` | 1 | `202611260420_customer_boleto_pix` | — |
| `public.customer_installment_bundle` | 2 | `202611220243_installment_contract_consent_payments` | — |
| `public.customer_installment_pix_target` | 4 | `202611220243_installment_contract_consent_payments` | — |
| `public.customer_payment_proof_snapshot` | 1 | `202611210225_customer_payment_proof_cancellation` | `lib/bank/payment-proof.ts` |
| `public.customer_pix_automatic_status` | 1 | `202611270462_customer_pix_automatic_status` | — |
| `public.customer_renegotiation` | 3 | `202611280511_review_followups` | — |
| `public.customer_request_agreement_offer` | 1 | `202611040094_ux_payments` | — |
| `public.customer_sale_payoff` | 4 | `202611220243_installment_contract_consent_payments` | — |
| `public.disable_store_webhook` | 1 | `202611270460_store_webhook_outbox` | `app/loja/integracoes/actions.ts` |
| `public.due_uncertain_asaas_charges` | 2 | `202611280484_store_fee_batch_reservation` | `lib/bank/asaas-charge-recovery.ts` |
| `public.enqueue_asaas_webhook` | 1 | `202611260434_asaas_webhook_queue` | `app/api/webhooks/asaas/route.ts` |
| `public.enqueue_overdue_store_webhooks` | 1 | `202611300526_store_webhook_overdue_boleto` | `app/api/cron/webhooks-lojas/route.ts` |
| `public.finish_asaas_webhook` | 1 | `202611260434_asaas_webhook_queue` | `app/api/cron/asaas-webhooks/route.ts` |
| `public.finish_asaas_webhook_retry` | 1 | `202611260303_asaas_webhook_anomaly_reprocessing` | `app/actions/reconciliation-resolution.ts` |
| `public.finish_payment_receipt` | 1 | `202611010033_requested_docs_receipts_upload_verify` | `app/api/cron/notificacoes/route.ts` |
| `public.finish_store_pix_change_notice` | 1 | `202611260401_store_pix_change_notices` | `lib/bank/store-pix-change.ts` |
| `public.finish_store_webhook` | 1 | `202611270460_store_webhook_outbox` | `app/api/cron/webhooks-lojas/route.ts` |
| `public.flag_payment_review` | 2 | `202611250267_entry_and_webhook_reconciliation` | `lib/bank/asaas-webhook.ts` |
| `public.flag_unattached_asaas_payment` | 1 | `202611100152_asaas_unattached_review` | `lib/bank/asaas-webhook.ts` |
| `public.inspect_reconciliation_payment` | 2 | `202611090128_asaas_billing` | `app/actions/reconciliation-resolution.ts` |
| `public.inspect_uncertain_asaas_charge` | 1 | `202611260295_uncertain_asaas_charge_recovery` | `app/actions/reconciliation-resolution.ts` |
| `public.install_store_webhook` | 1 | `202611270460_store_webhook_outbox` | `app/loja/integracoes/actions.ts` |
| `public.invalidate_manual_payment_pix` | 5 | `202611260321_manual_writeoff_step_up` | `lib/bank/manual-writeoff.ts` |
| `public.issue_collection_payment_link` | 1 | `202611280506_collection_live_payment_links` | `app/actions/collection-send.ts` |
| `public.list_store_webhook_deliveries` | 1 | `202611270460_store_webhook_outbox` | `app/loja/integracoes/page.tsx` |
| `public.list_store_webhooks` | 1 | `202611270460_store_webhook_outbox` | `app/loja/integracoes/page.tsx` |
| `public.manual_payment_approval` | 1 | `202611260343_dual_manual_payment_writeoff` | `app/actions/payments.ts` |
| `public.mark_agreement_installment_paid` | 9 | `202612220555_agreement_payment_method` | `app/actions/agreements.ts`, `app/actions/payments.ts` |
| `public.mark_external_provider_payment` | 1 | `202611300531_external_provider_payments` | `lib/bank/asaas-webhook.ts` |
| `public.mark_installment_paid` | 9 | `202611260343_dual_manual_payment_writeoff` | `app/actions/operator-tools.ts`, `app/actions/payments.ts` |
| `public.my_max_installments` | 1 | `202611040070_installment_limits` | `app/loja/etiquetas/page.tsx`, `app/loja/orcamentos/page.tsx`, `app/loja/produtos/[id]/page.tsx` +3 |
| `public.notify_expired_entry_pix` | 1 | `202611260302_entry_pix_expiry_notifications` | `app/api/cron/notificacoes/route.ts` |
| `public.operator_billing_agenda` | 1 | `202611270482_billing_agenda_and_reminder_totals` | — |
| `public.operator_billing_installment_page` | 4 | `202612200551_receivables_period` | `app/operador/cobrancas/page.tsx`, `app/operador/financeiro/recebimentos/exportar/route.ts`, `app/operador/financeiro/recebimentos/page.tsx` |
| `public.operator_billing_reminder_page` | 1 | `202611280483_operator_billing_pages` | `app/operador/cobrancas/lembretes/page.tsx` |
| `public.operator_billing_reminder_totals` | 1 | `202611270482_billing_agenda_and_reminder_totals` | — |
| `public.operator_charge_timeline` | 1 | `202611280508_store_operational_payment_records` | — |
| `public.operator_collection_productivity` | 2 | `202611260465_scoped_operator_evidence_reporting` | `app/operador/equipe/cobranca/page.tsx` |
| `public.operator_function_collection` | 1 | `202611260464_scoped_operator_workspaces` | `app/operador/funcoes/page.tsx` |
| `public.operator_overdue_workbench` | 1 | `202611260286_operator_scale` | `app/operador/vencidas/page.tsx` |
| `public.operator_receivables_summary` | 1 | `202612200551_receivables_period` | `app/operador/financeiro/page.tsx`, `app/operador/financeiro/recebimentos/page.tsx` |
| `public.overdue_buckets` | 1 | `202611040084_operator_wave` | — |
| `public.pay_link_agreement_pix_target` | 3 | `202611230260_installment_pix_manual_boleto_guard` | — |
| `public.pay_link_installment_pix_target` | 2 | `202611220238_customer_payment_proof_partial_reconciliation` | — |
| `public.payment_receipt_view` | 1 | `202611290520_payment_receipt_coupon` | — |
| `public.pending_asaas_refund_approvals` | 1 | `202611260340_asaas_installment_refunds` | — |
| `public.pending_store_pix_changes` | 1 | `202611260400_store_pix_change` | `app/operador/financeiro/contas-pix/page.tsx` |
| `public.portal_agreement_pix_target` | 6 | `202611230260_installment_pix_manual_boleto_guard` | — |
| `public.portal_installment_pix_target` | 3 | `202611220243_installment_contract_consent_payments` | — |
| `public.process_evolution_collection_reply` | 1 | `202611260376_evolution_collection_replies` | `app/api/webhooks/evolution/route.ts` |
| `public.purge_expired_evolution_collection_links` | 1 | `202611260376_evolution_collection_replies` | — |
| `public.read_store_pix_change_verification` | 1 | `202611260400_store_pix_change` | `lib/bank/store-pix-change.ts` |
| `public.receivables_aging` | 3 | `202611250275_store_staff_capabilities` | `app/operador/relatorios/exportar/route.ts` |
| `public.reconcile_cancelled_agreement_charge` | 1 | `202611270476_agreement_cancellation_asaas` | `lib/bank/agreement-boletos.ts` |
| `public.reconcile_customer_payment_proof_cancellations` | 1 | `202611220238_customer_payment_proof_partial_reconciliation` | `lib/bank/payment-proof.ts` |
| `public.reconcile_manual_payment_writeoff_cancellations` | 1 | `202611230259_manual_writeoff_environment_reconciliation` | `lib/bank/manual-writeoff.ts` |
| `public.reconcile_reserved_installment_boleto` | 2 | `202611260300_agreement_boleto_cancellation` | `lib/bank/reserved-boletos.ts` |
| `public.reconcile_uncertain_asaas_charge` | 1 | `202611260295_uncertain_asaas_charge_recovery` | `lib/bank/asaas-charge-recovery.ts` |
| `public.record_asaas_payment_review` | 3 | `202611260340_asaas_installment_refunds` | `app/actions/reconciliation-resolution.ts`, `lib/bank/asaas-webhook.ts` |
| `public.record_automatic_entry_charge` | 1 | `202611250267_entry_and_webhook_reconciliation` | `lib/bank/entry-charge.ts` |
| `public.record_collection_contact` | 2 | `202611260464_scoped_operator_workspaces` | `app/actions/collection-send.ts`, `app/actions/operations.ts`, `app/operador/funcoes/actions.ts` |
| `public.record_evolution_collection_link` | 1 | `202611260376_evolution_collection_replies` | `app/api/cron/notificacoes/route.ts` |
| `public.record_provider_payment` | 12 | `202611220255_same_asaas_charge_event_lifecycle` | `lib/bank/asaas-webhook.ts` |
| `public.register_agreement_boleto` | 3 | `202611060120_financial_management_actions` | `app/actions/agreements.ts` |
| `public.register_installment_boleto` | 6 | `202611160205_payment_creation_claims` | `app/actions/applications.ts`, `app/actions/operator-tools.ts` |
| `public.register_store_fee_boleto` | 3 | `202611060120_financial_management_actions` | `app/actions/fees.ts` |
| `public.release_collection_send` | 1 | `202611050116_collection_send_claims` | `app/actions/collection-send.ts` |
| `public.release_entry_charge` | 1 | `202611100154_entry_payment_methods` | `lib/bank/entry-charge.ts`, `lib/bank/pix-automatic.ts` |
| `public.release_sale_payment_creation` | 1 | `202611160205_payment_creation_claims` | `lib/bank/agreement-boletos.ts`, `lib/bank/boleto-charge.ts`, `lib/bank/bundle-charge.ts` +6 |
| `public.remember_asaas_charge` | 2 | `202611280484_store_fee_batch_reservation` | `lib/bank/asaas-webhook.ts`, `lib/bank/asaas.ts` |
| `public.reopen_asaas_refunded_installment` | 1 | `202611260340_asaas_installment_refunds` | `app/actions/reconciliation-resolution.ts` |
| `public.reprocess_reconciliation_payment` | 4 | `202611260320_reconciliation_step_up` | `app/actions/reconciliation-resolution.ts` |
| `public.request_store_pix_change` | 1 | `202611260400_store_pix_change` | `app/actions/store-pix-change.ts` |
| `public.reserve_agreement_boletos` | 2 | `202611260322_sale_contract_late_rates` | `lib/bank/agreement-boletos.ts` |
| `public.reserve_automatic_entry_payment` | 1 | `202611250267_entry_and_webhook_reconciliation` | `lib/bank/entry-charge.ts` |
| `public.reserve_customer_payment_proof` | 1 | `202611210225_customer_payment_proof_cancellation` | — |
| `public.reserve_entry_payment` | 5 | `202611250267_entry_and_webhook_reconciliation` | `lib/bank/entry-charge.ts`, `lib/bank/pix-automatic.ts` |
| `public.reserve_installment_boleto` | 1 | `202611160205_payment_creation_claims` | `lib/bank/boleto-charge.ts` |
| `public.reserve_installment_bundle` | 2 | `202611260294_consolidated_pix_replaces_asaas_boletos` | `lib/bank/bundle-charge.ts` |
| `public.reserve_installment_cancellation` | 2 | `202611260402_automatic_installment_cancellation` | `lib/bank/installment-cancellation.ts` |
| `public.reserve_installment_pix` | 3 | `202611260322_sale_contract_late_rates` | `lib/bank/installment-charge.ts` |
| `public.reserve_manual_writeoff_for_confirmation` | — | — | `lib/bank/manual-writeoff.ts` |
| `public.reserve_sale_payoff` | 2 | `202611260294_consolidated_pix_replaces_asaas_boletos` | `lib/bank/payoff-charge.ts` |
| `public.reserve_store_fee_charge` | 3 | `202611280484_store_fee_batch_reservation` | `lib/bank/store-fee-charge.ts` |
| `public.retry_store_webhook` | 1 | `202611270460_store_webhook_outbox` | `app/loja/integracoes/actions.ts` |
| `public.reverse_installment_write_off` | 1 | `202611040064_operator_edit_undo` | `app/actions/operator-edits.ts` |
| `public.reverse_manual_agreement_payment` | 1 | `202611060120_financial_management_actions` | — |
| `public.reverse_manual_entry_payment` | 1 | `202611040071_reverse_manual_payment` | `app/actions/payment-reversal.ts` |
| `public.reverse_manual_payment` | 1 | `202611040071_reverse_manual_payment` | `app/actions/payment-reversal.ts` |
| `public.schedule_overdue_reminders` | 6 | `202611290518_collection_ladder_eve` | `app/api/cron/notificacoes/route.ts` |
| `public.set_agreement_max_discount` | 3 | `202611260344_dual_financial_settings` | `app/actions/compliance.ts` |
| `public.set_agreement_offer_rules` | 1 | `202611040094_ux_payments` | `app/actions/ux-payments.ts` |
| `public.set_collection_policy` | 4 | `202611260344_dual_financial_settings` | `app/actions/fees.ts` |
| `public.set_default_payment_rates` | 4 | `202611260344_dual_financial_settings` | `app/actions/stores.ts` |
| `public.set_installment_limits` | 2 | `202611260319_rate_settings_step_up` | `app/actions/settings-installments.ts` |
| `public.stale_agreement_boletos` | 2 | `202611130184_audit_fixes` | `lib/bank/boleto-charge.ts` |
| `public.stale_installment_boletos` | 3 | `202611130184_audit_fixes` | `lib/bank/boleto-charge.ts` |
| `public.store_billing_block` | 1 | `202610310013_setup_block_and_operator_whatsapp` | `app/actions/payments.ts`, `app/actions/ux-wave.ts`, `app/loja/caixa/exportar/route.ts` +10 |
| `public.store_fee_batch_payment_context` | 1 | `202611280484_store_fee_batch_reservation` | `lib/bank/store-fee-batch.ts` |
| `public.store_network_fee_pix_page` | 1 | `202611280484_store_fee_batch_reservation` | `app/unidades/financeiro/mensalidades/page.tsx` |
| `public.store_overdue_customers` | 1 | `202611260404_store_overdue_customers` | `lib/queries/store-overdue.ts` |
| `public.store_pix_change_review` | 1 | `202611260400_store_pix_change` | `app/actions/store-pix-change.ts` |
| `public.store_pix_change_status` | 1 | `202611260400_store_pix_change` | `app/loja/repasses/conta/page.tsx` |
| `public.store_receivables_calendar` | 2 | `202611250275_store_staff_capabilities` | `app/loja/recebiveis/exportar/route.ts` |
| `public.update_store_billing_profile` | 3 | `202611260282_store_profile_contacts_only` | — |
| `public.verify_installment_cancellation` | 1 | `202611260325_installment_cancellation_provider` | `lib/bank/installment-cancellation.ts` |
| `public.vintage_installment_defaults` | 1 | `202611260455_vintage_installment_defaults` | `app/operador/safra/page.tsx`, `lib/operator/store-risk.ts` |
| `public.withdraw_agreement_proposal` | 2 | `202611040094_ux_payments` | `app/actions/operator-edits.ts` |
| `public.write_off_installment` | 3 | `202611260336_dual_ledger_approval` | `app/actions/compliance.ts` |
| `public.write_off_summary` | 1 | `202611020054_wave8_compliance_controls` | `app/operador/vencidas/portfolio.ts` |

## Crédito e análise

| Função | Versões | Última migration | Chamada pelo app |
|---|---:|---|---|
| `private.active_contract_identity_reviews` | 2 | `202612110545_customer_contract_face_capture` | — |
| `private.applicable_store_terms_document` | 1 | `202611260364_store_terms_notice_delivery` | — |
| `private.application_document_registered` | 1 | `202611150193_audit_remediations` | — |
| `private.application_external_spend` | 1 | `202611130190_payment_capacity` | `app/operador/analise/operator-capacity-panel.tsx`, `components/operator/capacity-card.tsx` |
| `private.applications_set_field_agent` | 2 | `202611260280_field_company_intake` | — |
| `private.apply_contract_identity_default` | 1 | `202611300532_owner_operating_settings` | — |
| `private.apply_decision` | 3 | `202611260315_store_credit_portfolio` | — |
| `private.auto_approve_personal_application` | 3 | `202611300529_auto_approval_payment_capacity` | — |
| `private.auto_assign_application` | 1 | `202611120168_credit_workflow` | — |
| `private.bind_contract_identity_verification` | 2 | `202611260351_contract_identity_context` | — |
| `private.bureau_apply_reuse` | 1 | `202611040069_bureau_reuse` | — |
| `private.bureau_price_items` | 1 | `202611040068_credit_bureau` | — |
| `private.bureau_reuse_source` | 2 | `202611260338_limit_bureau_report_reuse` | — |
| `private.bureau_store_price` | 1 | `202611040068_credit_bureau` | — |
| `private.can_see_application` | 1 | `202611130184_audit_fixes` | — |
| `private.cancel_application` | — | — | `app/actions/cancellations.ts` |
| `private.capacity_adjustments_immutable` | 1 | `202611130190_payment_capacity` | — |
| `private.capacity_snapshots_immutable` | 1 | `202611280511_review_followups` | — |
| `private.claim_bureau_consultation_request` | 1 | `202611160204_bureau_guardrails` | — |
| `private.clear_mismatched_application_phone_unit` | 1 | `202612100544_cellular_imei_reservations` | — |
| `private.contract_identity_context` | 1 | `202611260351_contract_identity_context` | — |
| `private.create_store_credit_topup` | 2 | `202611280508_store_operational_payment_records` | `lib/bank/store-credit-charge.ts` |
| `private.credit_product_metrics_enabled` | 1 | `202611270438_credit_product_events` | — |
| `private.credit_second_review_target` | 1 | `202611270475_analysis_claim_and_credit_second_review` | — |
| `private.crm_application_state_guard` | 1 | `202611060119_crm_management_actions` | — |
| `private.crm_can_application` | 1 | `202611060119_crm_management_actions` | — |
| `private.current_store_terms_document` | 1 | `202611260327_store_terms_signing` | — |
| `private.customer_similarity_digest` | 1 | `202611260460_customer_similarity_index` | — |
| `private.customer_similarity_enqueue` | 1 | `202611260460_customer_similarity_index` | — |
| `private.customer_similarity_legacy_review` | 1 | `202611260461_customer_similarity_review` | — |
| `private.customer_similarity_phone` | 1 | `202611260460_customer_similarity_index` | — |
| `private.external_spend_limit_cents` | 1 | `202611130190_payment_capacity` | — |
| `private.field_opportunity_link_application` | 2 | `202611260280_field_company_intake` | — |
| `private.finish_bureau_consultation_request` | 1 | `202611160204_bureau_guardrails` | — |
| `private.guard_customer_identity_contacts` | 2 | `202611260440_optional_customer_email` | — |
| `private.insert_credit_product_event` | 1 | `202611270438_credit_product_events` | — |
| `private.insert_pre_application` | 3 | `202611280497_validate_ficha_postal_code` | — |
| `private.limit_operator_saved_filters` | 1 | `202611050117_operator_saved_filters` | — |
| `private.limit_store_saved_filters` | 1 | `202611120177_store_saved_filters_groups` | — |
| `private.lock_application_customer` | 1 | `202611010016_store_resubmission_and_forecast` | — |
| `private.lock_customer_under_review` | 2 | `202611060119_crm_management_actions` | — |
| `private.notify_contract_identity_review` | 1 | `202612220553_contract_identity_status_visibility` | — |
| `private.notify_document_flag` | 1 | `202611010029_panel_improvements` | — |
| `private.open_principal_for_cpf` | 2 | `202611260315_store_credit_portfolio` | — |
| `private.person_document` | 2 | `202611030061_alphanumeric_cnpj` | — |
| `private.post_application_attachment_before_operator_scope` | — | — | — |
| `private.pre_application_visible` | 1 | `202611250275_store_staff_capabilities` | — |
| `private.preview_store_product_import` | 2 | `202611270443_store_api_product_write` | `app/loja/produtos/importar/actions.ts` |
| `private.publish_store_application_refresh` | 2 | `202612220558_online_form_application_conversion` | — |
| `private.queue_preapproval_notice` | 1 | `202611040097_ux_customer` | — |
| `private.record_application_product_events` | 2 | `202611270447_product_draft_abandonments` | — |
| `private.record_data_export_before_operator_cpf` | — | — | — |
| `private.record_decision_product_event` | 1 | `202611270438_credit_product_events` | — |
| `private.release_application_phone_unit` | 1 | `202612100544_cellular_imei_reservations` | — |
| `private.require_terms_for_new_application` | 1 | `202611260328_require_current_store_terms` | — |
| `private.reserve_application_phone_unit` | 1 | `202612100544_cellular_imei_reservations` | — |
| `private.review_dual_approval` | 3 | `202611260340_asaas_installment_refunds` | — |
| `private.set_application_customer_price_commission` | 1 | `202611260332_customer_price_commission` | — |
| `private.settings_values_for_review` | 1 | `202611260344_dual_financial_settings` | — |
| `private.start_store_consultation` | 1 | `202611250275_store_staff_capabilities` | `app/actions/bureau.ts` |
| `private.store_credit_move` | 2 | `202611040091_ux_store` | — |
| `private.submit_application_impl` | 1 | `202611260287_grouped_bank_statements` | — |
| `private.unit_application_open` | 2 | `202611250275_store_staff_capabilities` | — |
| `private.unit_can_upload_application` | 1 | `202611250275_store_staff_capabilities` | — |
| `private.valid_cpf` | 1 | `202611010032_store_full_registration` | — |
| `private.valid_store_signup_identity` | 1 | `202611050102_store_signup_documents` | — |
| `public.add_application_note` | 1 | `202611010029_panel_improvements` | `app/actions/improvements.ts` |
| `public.add_capacity_adjustment` | 1 | `202611130190_payment_capacity` | `app/actions/capacity.ts` |
| `public.add_cpf_restriction` | 1 | `202611010028_restrictions_support_collection_messages` | `app/actions/credit-lists.ts`, `app/actions/operations.ts` |
| `public.adjust_store_credit` | 1 | `202611040068_credit_bureau` | `app/actions/bureau.ts` |
| `public.ai_review_identity` | 1 | `202611040090_ai_document_review` | `app/api/cron/analise-ia/route.ts`, `lib/ai/document-precheck.ts` |
| `public.ai_review_input` | 1 | `202611030057_ai_review_auto_approval` | `app/api/cron/analise-ia/route.ts` |
| `public.ai_review_queue` | 3 | `202611280493_ai_queue_depth` | `app/api/cron/analise-ia/route.ts` |
| `public.application_attention_signals` | 3 | `202612160546_credcompras_name` | `app/operador/analise/analysis-view.tsx`, `lib/operator/load-application.ts` |
| `public.application_external_spend` | 1 | `202611130190_payment_capacity` | `app/operador/analise/operator-capacity-panel.tsx`, `components/operator/capacity-card.tsx` |
| `public.application_income_commitment` | 2 | `202611030057_ai_review_auto_approval` | `app/operador/analise/analysis-view.tsx`, `lib/capacity/load.ts`, `lib/operator/load-application.ts` |
| `public.application_request_list` | 4 | `202611270473_operator_proposal_cpf_boundary` | `lib/queries/applications.ts` |
| `public.assign_application` | 1 | `202611010029_panel_improvements` | `app/actions/credit-lists.ts`, `app/actions/credit-queue.ts`, `app/actions/improvements.ts` +1 |
| `public.assign_store_pre_application` | 1 | `202611250275_store_staff_capabilities` | `app/actions/store-tools.ts` |
| `public.attach_consultation_provider` | 2 | `202611160204_bureau_guardrails` | `lib/bureau/run.ts` |
| `public.auto_approve_application` | 3 | `202611250271_company_buyer` | `app/api/cron/analise-ia/route.ts` |
| `public.bulk_store_pre_applications` | 1 | `202611260394_bulk_store_pre_applications` | `app/actions/store-tools.ts` |
| `public.bureau_period_summary` | 1 | `202611040072_money_summaries` | `app/operador/consultas/bureau-view.tsx` |
| `public.cancel_application` | 4 | `202611250275_store_staff_capabilities` | `app/actions/cancellations.ts` |
| `public.case_followup_customer_decisions` | 1 | `202611090132_case_followup` | — |
| `public.claim_ai_review` | 2 | `202611250271_company_buyer` | `app/api/cron/analise-ia/route.ts` |
| `public.claim_bureau_consultation_submission` | 1 | `202611160204_bureau_guardrails` | — |
| `public.claim_document_precheck` | 2 | `202611250278_store_reporting_scopes` | `lib/ai/document-precheck.ts` |
| `public.claim_expired_store_signup_document_uploads` | 1 | `202611050111_store_signup_upload_reservations` | `lib/store/signup-document-cleanup.ts` |
| `public.claim_identity_capture` | 4 | `202611260350_identity_capture_refund` | `app/api/identidade/[token]/route.ts` |
| `public.claim_next_analysis_application` | 1 | `202611270475_analysis_claim_and_credit_second_review` | `app/actions/credit-queue.ts` |
| `public.claim_statement_extraction` | 1 | `202611130190_payment_capacity` | `lib/ai/statement-extraction.ts` |
| `public.cleanup_stale_identity_captures` | 1 | `202611220246_identity_capture_lease_cleanup` | — |
| `public.contract_identity_artifacts_for_cleanup` | 2 | `202612090543_identity_evidence_retention` | — |
| `public.contract_identity_auto_input` | 1 | `202611300533_contract_identity_auto_review` | `lib/identity/contract-auto-review.ts` |
| `public.contract_identity_portal_state` | 1 | `202611260352_contract_identity_review` | `app/api/identidade/contrato/[token]/route.ts`, `app/c/[token]/page.tsx` |
| `public.convert_pre_application` | 1 | `202612220558_online_form_application_conversion` | — |
| `public.cpf_credit_exposure` | 1 | `202611260314_cpf_credit_limit_decision` | `app/operador/analise/analysis-view.tsx`, `lib/operator/load-application.ts` |
| `public.cpf_restriction_links` | 1 | `202611120168_credit_workflow` | `app/operador/restricoes/page.tsx` |
| `public.create_identity_capture` | 3 | `202611250278_store_reporting_scopes` | `app/actions/identity.ts` |
| `public.create_store_credit_topup` | 3 | `202611250275_store_staff_capabilities` | `lib/bank/store-credit-charge.ts` |
| `public.credit_second_review_status` | 1 | `202611270475_analysis_claim_and_credit_second_review` | `lib/operator/load-application.ts` |
| `public.customer_preapproval` | 1 | `202611040078_cpf_preapprovals` | — |
| `public.expire_application_approvals` | 1 | `202611260301_application_approval_expiry` | `app/api/cron/notificacoes/route.ts` |
| `public.expire_cpf_restrictions` | 1 | `202611120168_credit_workflow` | `app/api/cron/notificacoes/route.ts` |
| `public.field_commission_statement` | 2 | `202611260298_field_commission_policy` | `app/rua/comissoes/informe/route.ts`, `app/rua/comissoes/page.tsx` |
| `public.finish_consultation` | 1 | `202611040068_credit_bureau` | `lib/bureau/run.ts` |
| `public.finish_identity_capture` | 4 | `202611260350_identity_capture_refund` | `app/api/identidade/[token]/route.ts` |
| `public.finish_store_signup_document_upload_cleanup` | 1 | `202611050111_store_signup_upload_reservations` | `lib/store/signup-document-cleanup.ts` |
| `public.flag_document` | 1 | `202611010029_panel_improvements` | `app/actions/credit-queue.ts`, `app/actions/improvements.ts` |
| `public.get_bureau_consultation_result` | 1 | `202611230262_bureau_submission_reconciliation` | `app/loja/consultas/[id]/page.tsx`, `app/operador/consultas/[id]/page.tsx`, `components/operator/bureau-card.tsx` |
| `public.grant_cpf_preapproval` | 1 | `202611040078_cpf_preapprovals` | `app/actions/preapprovals.ts` |
| `public.identity_capture_info` | 2 | `202611210220_identity_capture_leases` | `app/api/identidade/[token]/route.ts`, `app/identidade/[token]/page.tsx` |
| `public.list_contract_identity_reviews` | 3 | `202612220553_contract_identity_status_visibility` | `app/operador/caixa/inbox-view.tsx`, `app/operador/identidade/page.tsx`, `lib/nav-counts.ts` |
| `public.manage_application_record` | 4 | `202611260301_application_approval_expiry` | `app/actions/application-management.ts` |
| `public.mark_bureau_submission_uncertain` | 1 | `202611230262_bureau_submission_reconciliation` | `lib/bureau/run.ts` |
| `public.notify_expiring_preapprovals` | 2 | `202611280511_review_followups` | `app/api/cron/notificacoes/route.ts` |
| `public.open_contract_identity_review_artifact` | 2 | `202612090543_identity_evidence_retention` | `app/api/operador/identidade/[id]/[artifact]/route.ts` |
| `public.operator_change_preapproval_batch` | 1 | `202611270449_preapproval_batch` | `app/actions/credit-lists.ts` |
| `public.operator_cpf_principal` | 1 | `202611260433_operator_cpf_overview` | `app/operador/cpf/r/[ref]/page.tsx` |
| `public.operator_customer_duplicate_review` | 1 | `202611260416_customer_duplicate_review_requests` | `components/operator/customer-duplicate-review.tsx` |
| `public.operator_customer_similarity_badges` | 1 | `202611260461_customer_similarity_review` | `lib/operator/load-application.ts`, `lib/operator/load-queue.ts` |
| `public.operator_customer_similarity_comparison` | 1 | `202611260461_customer_similarity_review` | `app/operador/cadastros-parecidos/page.tsx` |
| `public.operator_customer_similarity_groups` | 1 | `202611260461_customer_similarity_review` | `app/operador/cadastros-parecidos/page.tsx` |
| `public.operator_link_customer_similarity` | 1 | `202611260461_customer_similarity_review` | `app/actions/sales-customers.ts` |
| `public.operator_preapproval_campaign` | 1 | `202611260286_operator_scale` | `app/operador/pre-aprovados/campanha/route.ts` |
| `public.operator_preapproval_candidates` | 1 | `202611260286_operator_scale` | — |
| `public.operator_preapproval_list` | 1 | `202611040078_cpf_preapprovals` | `app/operador/pre-aprovados/page.tsx` |
| `public.operator_preapproval_summary` | 1 | `202611260286_operator_scale` | — |
| `public.operator_review_customer_similarity` | 1 | `202611260461_customer_similarity_review` | `app/actions/sales-customers.ts` |
| `public.operator_review_times` | 1 | `202611040084_operator_wave` | `app/operador/painel/dashboard-view.tsx` |
| `public.operator_statement_ai_usage` | 1 | `202611270469_operator_statement_ai_usage` | `lib/operator/receipt-components.ts` |
| `public.orphan_application_chat_objects` | 1 | `202611120180_chat_attachments_and_tools` | `app/api/cron/notificacoes/route.ts` |
| `public.orphan_document_objects` | 3 | `202612220559_keep_online_form_documents` | `app/api/cron/notificacoes/route.ts` |
| `public.portal_accept_contract_with_identity` | 1 | `202611260351_contract_identity_context` | — |
| `public.post_application_attachment` | 4 | `202611260462_operator_credit_file_boundary` | `app/api/solicitacoes/anexo/route.ts` |
| `public.post_application_message` | 3 | `202611250275_store_staff_capabilities` | `app/actions/store-tools.ts`, `app/actions/wave2.ts` |
| `public.preview_store_company_contact_import` | 1 | `202612040535_store_company_contacts` | `app/loja/clientes/empresas/actions.ts` |
| `public.preview_store_customer_import` | 5 | `202611270444_store_api_customer_write` | `app/loja/clientes/importar/actions.ts` |
| `public.preview_store_nfe_import` | 1 | `202611260445_store_nfe_catalog_import` | `app/loja/produtos/importar/nfe/actions.ts` |
| `public.preview_store_product_import` | 5 | `202611260445_store_nfe_catalog_import` | `app/loja/produtos/importar/actions.ts` |
| `public.purge_expired_application_documents` | 2 | `202611060127_document_retention` | `app/api/cron/notificacoes/route.ts` |
| `public.rate_application` | 1 | `202611010029_panel_improvements` | `app/actions/improvements.ts` |
| `public.record_contract_identity_auto_review` | 1 | `202611300533_contract_identity_auto_review` | `lib/identity/contract-auto-review.ts` |
| `public.record_credit_second_review` | 1 | `202611270475_analysis_claim_and_credit_second_review` | `app/actions/improvements.ts` |
| `public.refresh_customer_similarity_signals` | 1 | `202611260460_customer_similarity_index` | `app/api/cron/saude/route.ts` |
| `public.release_ai_review_claim` | 1 | `202611150193_audit_remediations` | `app/api/cron/analise-ia/route.ts` |
| `public.release_identity_capture` | 5 | `202611260350_identity_capture_refund` | `app/api/identidade/[token]/route.ts` |
| `public.release_store_signup_document_upload` | 1 | `202611050111_store_signup_upload_reservations` | `app/actions/store-signup.ts` |
| `public.remove_cpf_restriction` | 1 | `202611010028_restrictions_support_collection_messages` | `app/actions/operations.ts` |
| `public.renew_identity_capture_lease` | 2 | `202611260350_identity_capture_refund` | `app/api/identidade/[token]/route.ts` |
| `public.reopen_application` | 1 | `202611010029_panel_improvements` | `app/actions/improvements.ts` |
| `public.reopen_reconciliation_review` | 2 | `202611260320_reconciliation_step_up` | — |
| `public.request_customer_duplicate_review` | 1 | `202611260416_customer_duplicate_review_requests` | `app/actions/customer-duplicate-review.ts` |
| `public.reserve_contract_identity_document_ocr` | 2 | `202611300533_contract_identity_auto_review` | `app/operador/identidade/actions.ts` |
| `public.reserve_store_signup_document_upload` | 1 | `202611050111_store_signup_upload_reservations` | `app/actions/admin-management.ts`, `app/actions/store-signup.ts` |
| `public.resolve_bureau_submission_uncertain` | 1 | `202611230262_bureau_submission_reconciliation` | `app/actions/bureau.ts` |
| `public.review_application` | 7 | `202611050109_review_documents_atomic` | — |
| `public.review_company_application` | 1 | `202611250271_company_buyer` | — |
| `public.review_contract_identity` | 1 | `202611260352_contract_identity_review` | `app/operador/identidade/actions.ts` |
| `public.review_reconciliation_item` | 2 | `202611060123_payment_completion` | `app/actions/reconciliation.ts` |
| `public.review_store_terms_closure` | 1 | `202611260369_review_store_terms_closure` | `app/actions/store-terms-closure.ts` |
| `public.review_store_terms_representation` | 1 | `202611260330_store_terms_representation` | `app/actions/store-terms-representation.ts` |
| `public.revoke_cpf_preapproval` | 1 | `202611040078_cpf_preapprovals` | `app/actions/preapprovals.ts` |
| `public.sale_cancellation_preview` | 3 | `202611250278_store_reporting_scopes` | `lib/operator/load-application.ts`, `lib/store/load-application.ts` |
| `public.save_application_checklist` | 1 | `202611010029_panel_improvements` | `app/actions/credit-queue.ts`, `app/actions/improvements.ts` |
| `public.save_capacity_snapshot` | 2 | `202611150193_audit_remediations` | `lib/capacity/load.ts` |
| `public.save_store_application_draft` | 1 | `202611270477_atomic_store_application_draft` | `app/actions/applications.ts` |
| `public.set_application_phone_unit` | 1 | `202612100544_cellular_imei_reservations` | `app/actions/applications.ts` |
| `public.set_application_priority` | 1 | `202611120168_credit_workflow` | `app/actions/application-detail.ts`, `app/actions/credit-queue.ts` |
| `public.set_bureau_bundles` | 1 | `202611040091_ux_store` | `app/actions/ux-wave.ts` |
| `public.set_bureau_reuse_days` | 2 | `202611260338_limit_bureau_report_reuse` | — |
| `public.set_bureau_settings` | 1 | `202611040068_credit_bureau` | — |
| `public.set_bureau_settings_full` | 2 | `202611260338_limit_bureau_report_reuse` | `app/actions/bureau.ts` |
| `public.set_cpf_credit_limit` | 3 | `202611260317_credit_policy_step_up` | `app/actions/improvements.ts` |
| `public.set_credit_second_review_threshold` | 1 | `202611270475_analysis_claim_and_credit_second_review` | `app/actions/flow.ts` |
| `public.set_dual_approval_limit` | 1 | `202611260335_dual_advance_approval` | `app/actions/ux-payments.ts` |
| `public.set_pre_application_extras` | 3 | `202611290521_pre_application_extras_service` | `app/api/ficha/[slug]/route.ts` |
| `public.set_pre_application_status` | 3 | `202611250275_store_staff_capabilities` | `app/actions/store-edits.ts`, `app/actions/store-tools.ts` |
| `public.set_requested_documents` | 1 | `202611010033_requested_docs_receipts_upload_verify` | — |
| `public.set_store_credit_alert` | 1 | `202611040091_ux_store` | `app/actions/ux-wave.ts` |
| `public.set_store_credit_portfolio` | 1 | `202611260315_store_credit_portfolio` | `app/actions/improvements.ts` |
| `public.start_application_review` | 3 | `202611030058_operator_flow_fixes` | `app/actions/applications.ts` |
| `public.start_customer_registration_with_document` | 1 | `202611260284_customer_registration_documents` | `app/api/cliente/cadastro/route.ts` |
| `public.start_operator_consultation` | 4 | `202611160204_bureau_guardrails` | `app/actions/bureau.ts` |
| `public.start_operator_free_consultation` | 4 | `202611210219_operator_free_consultation_purpose` | `app/actions/bureau.ts` |
| `public.start_store_consultation` | 5 | `202611250275_store_staff_capabilities` | `app/actions/bureau.ts` |
| `public.statement_extraction_queue` | 3 | `202611280493_ai_queue_depth` | `lib/ai/statement-extraction.ts` |
| `public.store_company_preapproval_list` | 1 | `202612090542_company_preapprovals` | `app/loja/pre-aprovados/page.tsx` |
| `public.store_cpf_lookup` | 2 | `202611250275_store_staff_capabilities` | `app/actions/store-tools.ts` |
| `public.store_cpf_preapproval` | 2 | `202611250275_store_staff_capabilities` | `app/actions/store-tools.ts`, `app/loja/solicitacoes/nova/page.tsx` |
| `public.store_credit_portfolios` | 1 | `202611260315_store_credit_portfolio` | `app/operador/analise/analysis-view.tsx`, `lib/operator/load-application.ts`, `lib/operator/load-queue.ts` +1 |
| `public.store_customer_preapprovals` | 2 | `202611250275_store_staff_capabilities` | `app/loja/recompra/page.tsx` |
| `public.store_pre_application_assignees` | 1 | `202611250275_store_staff_capabilities` | `app/loja/fichas/page.tsx` |
| `public.store_preapproval_list` | 1 | `202612090541_store_preapproval_list` | `app/loja/pre-aprovados/page.tsx` |
| `public.store_terms_closure_preview` | 2 | `202611270471_store_terms_closure_preview_request` | `app/operador/configuracoes/contratos-loja/encerramento/page.tsx` |
| `public.submit_application` | 7 | `202611250275_store_staff_capabilities` | `app/actions/applications.ts` |
| `public.submit_contract_identity_capture` | 3 | `202611300533_contract_identity_auto_review` | `app/api/identidade/contrato/[token]/route.ts` |
| `public.submit_field_pre_application` | 3 | `202611210217_pre_application_payload_fingerprint` | `app/actions/field.ts` |
| `public.submit_pre_application` | 4 | `202611210217_pre_application_payload_fingerprint` | `app/api/ficha/[slug]/route.ts` |
| `public.sync_bureau_items` | 1 | `202611040068_credit_bureau` | `lib/bureau/run.ts` |
| `public.touch_application_view` | 1 | `202611120168_credit_workflow` | `app/actions/credit-queue.ts` |
| `public.update_cpf_restriction` | 1 | `202611120168_credit_workflow` | `app/actions/credit-lists.ts` |
| `public.update_preapproval` | 2 | `202611120175_security_fixes` | `app/actions/credit-lists.ts` |

## Vendas, contratos e catálogo

| Função | Versões | Última migration | Chamada pelo app |
|---|---:|---|---|
| `private.adjust_stock` | 1 | `202611250275_store_staff_capabilities` | `app/actions/products.ts` |
| `private.apply_store_product_import` | 1 | `202611270443_store_api_product_write` | `app/loja/produtos/importar/actions.ts` |
| `private.apply_store_product_import_for_unit` | 2 | `202611300527_store_import_services` | — |
| `private.block_cellular_retail_sale` | 1 | `202612100544_cellular_imei_reservations` | — |
| `private.block_reject_during_sale_cancellation` | 1 | `202611220241_sale_cancellation_asaas_guard` | — |
| `private.can_change_network_product_price` | 1 | `202611260413_store_network_catalog` | — |
| `private.can_see_sale` | 1 | `202611130184_audit_fixes` | — |
| `private.cancel_contract_with_sale` | 1 | `202611010026_sale_contracts` | — |
| `private.check_approved_customer_price` | 1 | `202611260332_customer_price_commission` | — |
| `private.check_nfe_catalog_assignment` | 1 | `202611260445_store_nfe_catalog_import` | — |
| `private.complete_sale` | — | — | `app/actions/applications.ts` |
| `private.create_sale_contract` | 1 | `202611010026_sale_contracts` | — |
| `private.customer_price_contract_supported` | 1 | `202611260332_customer_price_commission` | — |
| `private.customer_repurchase_units` | 1 | `202611260426_customer_repurchase_consent` | — |
| `private.field_commission_payable_at` | 1 | `202611260298_field_commission_policy` | — |
| `private.guard_imei_tracked_product` | 1 | `202612100544_cellular_imei_reservations` | — |
| `private.guard_network_product_prices` | 1 | `202611260413_store_network_catalog` | — |
| `private.guard_sale_cancellation` | 2 | `202611120178_fix_sale_cancellation_guard` | — |
| `private.guard_sale_delivery_contract` | 1 | `202612220557_delivery_requires_accepted_contract` | — |
| `private.guard_sale_delivery_update` | 1 | `202611230261_sale_delivery_evidence_guard` | — |
| `private.module_export_before_aftersale_deadlines` | — | — | — |
| `private.network_product_key` | 1 | `202611280513_network_stock_transfers` | — |
| `private.nfe_catalog_item` | 1 | `202611260445_store_nfe_catalog_import` | — |
| `private.notify_contract_accepted` | 1 | `202611010037_sale_and_contract_notifications` | — |
| `private.notify_sale_cancelled` | 1 | `202611010024_notification_center` | — |
| `private.notify_sale_completed` | 1 | `202611010037_sale_and_contract_notifications` | — |
| `private.plan_store_product_import` | 2 | `202611300527_store_import_services` | — |
| `private.preserve_sale_customer_price` | 1 | `202611260332_customer_price_commission` | — |
| `private.product_event_duration` | 1 | `202611270438_credit_product_events` | — |
| `private.protect_accepted_contract` | 1 | `202611010026_sale_contracts` | — |
| `private.record_contract_acceptance_product_event` | 1 | `202611270438_credit_product_events` | — |
| `private.record_contract_link_product_event` | 1 | `202611270438_credit_product_events` | — |
| `private.record_data_export_before_catalog` | — | — | — |
| `private.record_data_export_before_repurchase` | — | — | — |
| `private.record_import_product_events` | 2 | `202611270458_store_bulk_import` | — |
| `private.record_sale_product_event` | 1 | `202611270438_credit_product_events` | — |
| `private.render_contract` | 10 | `202612160546_credcompras_name` | — |
| `private.repurchase_verified_whatsapp` | 1 | `202611260427_gate_repurchase_invitation` | — |
| `private.request_sale_cancellation` | — | — | `app/actions/store-tools.ts` |
| `private.require_sale_contract` | 1 | `202611160201_require_sale_contract` | — |
| `private.resolve_product_draft_deadline` | 1 | `202611270447_product_draft_abandonments` | — |
| `private.reverse_stock_movement` | 1 | `202611280513_network_stock_transfers` | `app/actions/catalog-management.ts` |
| `private.rotate_product_event_partitions` | 1 | `202611270437_product_events` | — |
| `private.sale_cancel_blocker` | 1 | `202611110160_cancelled_sale_charges` | `app/actions/cancellations.ts`, `app/actions/store-tools.ts`, `lib/operator/load-application.ts` +1 |
| `private.sale_open_balance` | 1 | `202611290520_payment_receipt_coupon` | — |
| `private.sales_cancel_field_commission` | 2 | `202611260298_field_commission_policy` | — |
| `private.sales_field_commission` | 1 | `202611030059_field_team` | — |
| `private.sales_stock_out` | 1 | `202611040067_products_inventory` | — |
| `private.sales_stock_return` | 1 | `202611040067_products_inventory` | — |
| `private.set_sale_commission` | 3 | `202611260332_customer_price_commission` | — |
| `private.set_sale_entry_status` | 1 | `202610310006_bank_payments_and_payouts` | — |
| `private.stage_store_product_import` | 1 | `202611270443_store_api_product_write` | — |
| `private.store_cash_register_balance` | 1 | `202611260409_store_cash_register` | — |
| `private.store_cash_register_lock` | 1 | `202611260409_store_cash_register` | — |
| `private.store_quotations_data` | 2 | `202611250275_store_staff_capabilities` | — |
| `private.store_repurchase_unit` | 1 | `202611260424_store_repurchase_contacts` | — |
| `private.store_sales_report_components` | — | — | — |
| `private.unit_sale_signature_visible` | 2 | `202611250275_store_staff_capabilities` | — |
| `public.adjust_stock` | 4 | `202612100544_cellular_imei_reservations` | `app/actions/products.ts` |
| `public.adjust_store_product_prices` | 1 | `202611260417_bulk_store_product_prices` | `app/actions/bulk-product-prices.ts` |
| `public.apply_store_nfe_import` | 1 | `202611260445_store_nfe_catalog_import` | `app/loja/produtos/importar/nfe/actions.ts` |
| `public.apply_store_product_import` | 3 | `202611270458_store_bulk_import` | `app/loja/produtos/importar/actions.ts` |
| `public.cancel_sale` | 3 | `202611220242_sale_cancellation_finance_permission` | `app/actions/cancellations.ts` |
| `public.capture_product_draft_abandonments` | 1 | `202611270447_product_draft_abandonments` | `app/api/cron/retencao/route.ts` |
| `public.case_followup_aftersales` | 1 | `202611090132_case_followup` | `app/operador/pos-venda/page.tsx` |
| `public.claim_contract_deliveries` | 2 | `202611260323_automatic_collection_hours` | `app/api/cron/notificacoes/route.ts` |
| `public.claim_contract_pdf` | 1 | `202611260310_contract_pdf_claim` | `lib/contracts/pdf.ts` |
| `public.claim_contract_reminders` | 2 | `202611060124_delivery_completion` | — |
| `public.claim_manual_contract_delivery` | 1 | `202611060124_delivery_completion` | `app/actions/wave3.ts` |
| `public.claim_sale_link_delivery` | 1 | `202611260353_sale_link_delivery_idempotency` | `lib/messages/welcome.ts` |
| `public.complete_sale` | 6 | `202611250275_store_staff_capabilities` | `app/actions/applications.ts` |
| `public.customer_accept_contract` | 1 | `202611010038_customer_app` | — |
| `public.customer_accept_contract_with_evidence` | 4 | `202611260351_contract_identity_context` | `app/api/cliente/aceite/route.ts` |
| `public.customer_contract` | 5 | `202611260332_customer_price_commission` | `app/api/cliente/aceite/route.ts` |
| `public.customer_contract_face_capture_info` | 2 | `202612220553_contract_identity_status_visibility` | `app/api/cliente/aceite/identidade/route.ts` |
| `public.decide_sale_cancellation` | 1 | `202611010040_store_panel_features` | `app/actions/store-tools.ts` |
| `public.get_field_commission_policy` | 1 | `202611260298_field_commission_policy` | `app/operador/configuracoes/comissoes-rua/page.tsx` |
| `public.get_store_nfe_margin_default` | 1 | `202611260446_store_nfe_margin_default` | `app/loja/produtos/importar/nfe/page.tsx` |
| `public.import_store_api_products` | 2 | `202611270444_store_api_customer_write` | `lib/store/api-write.ts` |
| `public.maintain_product_event_partitions` | 1 | `202611270437_product_events` | `app/api/cron/retencao/route.ts` |
| `public.manage_catalog_product` | 2 | `202611250275_store_staff_capabilities` | `app/actions/catalog-management.ts` |
| `public.operator_product_usage` | 1 | `202611270439_operator_product_usage` | `lib/operator/product-usage.ts` |
| `public.operator_sales_monthly_totals` | 1 | `202611270461_operator_sales_monthly_totals` | `app/operador/vendas/page.tsx` |
| `public.operator_sales_page` | 2 | `202611270452_operator_sales_cpf_boundary` | `lib/queries/sales.ts` |
| `public.pay_field_commissions` | 3 | `202611260298_field_commission_policy` | — |
| `public.pay_field_commissions_with_reference` | 1 | `202611280508_store_operational_payment_records` | `app/actions/field.ts` |
| `public.portal_accept_contract` | 2 | `202611160198_contract_consent_confirmation` | — |
| `public.portal_accept_contract_with_evidence` | 2 | `202611250272_company_contracts` | — |
| `public.portal_contract` | 4 | `202611260352_contract_identity_review` | `app/api/contratos/aceite/route.ts`, `app/c/[token]/contrato/route.ts` |
| `public.public_store_products` | 2 | `202611040067_products_inventory` | — |
| `public.publish_store_network_catalog` | 1 | `202611260413_store_network_catalog` | `app/actions/network-catalog.ts` |
| `public.read_store_api_product` | 2 | `202611270442_store_api_resource_reads` | `app/api/v1/produtos/route.ts` |
| `public.record_customer_contract_face_result` | 1 | `202612110545_customer_contract_face_capture` | `lib/identity/customer-contract-face-review.ts` |
| `public.record_sale_links_sent` | 2 | `202611250275_store_staff_capabilities` | `app/actions/ux-wave.ts` |
| `public.regenerate_sale_contract` | 2 | `202611120183_regenerate_pending_contract` | `app/actions/contracts.ts` |
| `public.release_contract_pdf` | 1 | `202611260310_contract_pdf_claim` | `lib/contracts/pdf.ts` |
| `public.release_sale_cancellation` | 1 | `202611220241_sale_cancellation_asaas_guard` | `lib/bank/sale-cancellation.ts` |
| `public.request_sale_cancellation` | 3 | `202611250275_store_staff_capabilities` | `app/actions/store-tools.ts` |
| `public.reserve_sale_cancellation` | 1 | `202611220241_sale_cancellation_asaas_guard` | `lib/bank/sale-cancellation.ts` |
| `public.resolve_field_commission_cancellation` | 1 | `202611260298_field_commission_policy` | `app/actions/field.ts` |
| `public.reverse_manual_commission_mark` | 2 | `202611260298_field_commission_policy` | — |
| `public.reverse_stock_movement` | 4 | `202612100544_cellular_imei_reservations` | `app/actions/catalog-management.ts` |
| `public.sale_cancel_blocker` | 1 | `202611110160_cancelled_sale_charges` | `app/actions/cancellations.ts`, `app/actions/store-tools.ts`, `lib/operator/load-application.ts` +1 |
| `public.sales_cohort_report` | 1 | `202611040084_operator_wave` | `app/operador/relatorios/page.tsx` |
| `public.sales_since_summary` | 2 | `202611250275_store_staff_capabilities` | `app/loja/tv/page.tsx`, `app/operador/indicadores/page.tsx`, `app/operador/tv/page.tsx` |
| `public.save_contract_template` | 3 | `202611260339_validate_customer_contract_template` | `app/actions/contracts.ts` |
| `public.save_store_product` | 3 | `202612100544_cellular_imei_reservations` | `app/actions/products.ts` |
| `public.set_field_commission_policy` | 1 | `202611260298_field_commission_policy` | `app/actions/field.ts` |
| `public.set_store_commission_in_price` | 1 | `202611290519_store_commission_in_price_toggle` | `app/actions/compliance.ts` |
| `public.set_store_nfe_margin_default` | 1 | `202611260446_store_nfe_margin_default` | `app/loja/produtos/importar/nfe/actions.ts` |
| `public.store_add_aftersale_event` | 3 | `202611250275_store_staff_capabilities` | `app/actions/store-modules.ts` |
| `public.store_aftersales_page` | 4 | `202611260423_store_aftersale_deadlines` | `app/loja/pos-venda/page.tsx` |
| `public.store_cash_register` | 1 | `202611260409_store_cash_register` | `lib/store/cash-register.ts` |
| `public.store_cash_register_record` | 1 | `202611260409_store_cash_register` | `app/actions/cash-register.ts` |
| `public.store_catalog_page` | 1 | `202611280486_store_catalog_paging` | `app/loja/produtos/page.tsx` |
| `public.store_close_quotation` | 2 | `202611250275_store_staff_capabilities` | `app/actions/store-modules.ts` |
| `public.store_commission_in_price_available` | 1 | `202611260332_customer_price_commission` | `app/actions/applications.ts`, `app/loja/solicitacoes/nova/page.tsx` |
| `public.store_commission_in_price_enabled` | 1 | `202611290519_store_commission_in_price_toggle` | `app/operador/lojas/[id]/store-view.tsx` |
| `public.store_convert_quotation` | 2 | `202611250275_store_staff_capabilities` | `app/actions/store-modules.ts` |
| `public.store_counter_accept_contract` | 3 | `202611250275_store_staff_capabilities` | — |
| `public.store_counter_accept_contract_with_evidence` | 3 | `202611250275_store_staff_capabilities` | `app/actions/store-tools.ts` |
| `public.store_create_retail_aftersale_case` | 2 | `202611250275_store_staff_capabilities` | `app/actions/retail-sales.ts` |
| `public.store_create_retail_sale` | 2 | `202611250275_store_staff_capabilities` | `app/actions/retail-sales.ts` |
| `public.store_mark_repurchase_contacted` | 1 | `202611260424_store_repurchase_contacts` | `app/loja/recompra/actions.ts` |
| `public.store_network_stock` | 1 | `202611280513_network_stock_transfers` | `app/unidades/estoque/page.tsx` |
| `public.store_quotations_export` | 2 | `202611250275_store_staff_capabilities` | — |
| `public.store_quotations_page` | 2 | `202611090140_module_exports` | `app/loja/orcamentos/page.tsx` |
| `public.store_repurchase_candidates` | 2 | `202611250275_store_staff_capabilities` | `app/api/loja/home-insights/route.ts` |
| `public.store_repurchase_invitation` | 1 | `202611260427_gate_repurchase_invitation` | `app/loja/recompra/actions.ts` |
| `public.store_repurchase_invitation_available` | 1 | `202611270467_store_repurchase_invitation_available` | — |
| `public.store_repurchase_list` | 2 | `202611260427_gate_repurchase_invitation` | `app/loja/recompra/exportar/route.ts`, `app/loja/recompra/page.tsx` |
| `public.store_retail_catalog` | 1 | `202611280487_store_retail_catalog` | `app/loja/vendas-pagas/catalogo/route.ts` |
| `public.store_sales_report` | 2 | `202611260452_store_sales_result` | `lib/store/sales-report.ts` |
| `public.store_save_quotation` | 2 | `202611250275_store_staff_capabilities` | `app/actions/store-modules.ts` |
| `public.store_update_retail_aftersale_case` | 2 | `202611250275_store_staff_capabilities` | `app/actions/retail-sales.ts` |
| `public.submit_customer_contract_face_capture` | 2 | `202612220553_contract_identity_status_visibility` | `app/api/cliente/aceite/identidade/route.ts` |
| `public.withdraw_sale_cancellation_request` | 2 | `202611250275_store_staff_capabilities` | `app/actions/store-edits.ts` |

## Clientes e atendimento

| Função | Versões | Última migration | Chamada pelo app |
|---|---:|---|---|
| `private.announcement_targets_store` | 1 | `202611010041_operator_panel_features` | — |
| `private.apply_store_customer_import` | — | — | `app/loja/clientes/importar/actions.ts` |
| `private.apply_store_customer_import_for_unit` | 1 | `202611270444_store_api_customer_write` | — |
| `private.contact_change_summary` | 1 | `202611060125_customer_contact_verification` | — |
| `private.contact_channel_blocked` | 1 | `202611260355_collection_contact_preferences` | — |
| `private.copy_notifications_to_unit_links` | 2 | `202611280511_review_followups` | — |
| `private.create_bound_customer_request` | 1 | `202611260376_evolution_collection_replies` | — |
| `private.crm_can_customer` | 1 | `202611060119_crm_management_actions` | — |
| `private.crm_contact_locked` | 2 | `202611060125_customer_contact_verification` | — |
| `private.customer_code_daily_locked` | 1 | `202611260308_customer_daily_code_attempts` | — |
| `private.customer_data_export` | — | — | `app/operador/lgpd/exportar/route.ts` |
| `private.customer_self_export` | — | — | — |
| `private.customer_timeline_events` | 1 | `202611090143_customer_timeline_read` | — |
| `private.evolution_br_number` | 1 | `202611260376_evolution_collection_replies` | — |
| `private.is_legacy_customer_import_email` | 1 | `202611260440_optional_customer_email` | — |
| `private.keep_unit_request_origin` | 2 | `202611260412_matrix_branch_requests` | — |
| `private.log_support_ticket_changes` | 1 | `202611250264_support_center` | — |
| `private.manage_customer_registration` | — | — | `app/actions/customer-management.ts` |
| `private.operator_function_safe_support_text` | 1 | `202611260464_scoped_operator_workspaces` | — |
| `private.plan_store_company_contact_import` | 1 | `202612040535_store_company_contacts` | — |
| `private.plan_store_customer_import` | 2 | `202611270444_store_api_customer_write` | — |
| `private.plan_store_customer_import_for_actor` | 1 | `202611270444_store_api_customer_write` | — |
| `private.plan_store_customer_import_with_note_for_actor` | 1 | `202611270444_store_api_customer_write` | — |
| `private.plan_store_customer_import_with_observation` | 2 | `202611270444_store_api_customer_write` | — |
| `private.purge_customer_notices` | 1 | `202611040097_ux_customer` | — |
| `private.queue_referral_notice` | 1 | `202611040097_ux_customer` | — |
| `private.queue_store_terms_change_notice` | 1 | `202611260364_store_terms_notice_delivery` | — |
| `private.record_customer_request_change` | 1 | `202611060122_customer_organization_actions` | — |
| `private.request_financial_settings` | 2 | `202611290522_dual_settings_supersede` | — |
| `private.request_platform_tariff_release` | 1 | `202611260380_platform_tariff_vigency` | — |
| `private.request_revert_platform_settings_before_tariff_vigency` | — | — | — |
| `private.requested_store_id` | 1 | `202611130186_multiple_units` | — |
| `private.save_customer_registration` | 4 | `202611280495_validate_changed_customer_email` | `app/actions/customer-management.ts` |
| `private.serialize_customer_link_creation` | 1 | `202611060125_customer_contact_verification` | — |
| `private.stage_store_customer_import` | 1 | `202611270444_store_api_customer_write` | — |
| `private.store_notice_channel_supported` | 1 | `202611260425_store_notification_preferences` | — |
| `private.store_support_ticket_visible` | 1 | `202611250275_store_staff_capabilities` | — |
| `private.store_terms_change_notice_days` | 1 | `202611260360_store_terms_release_sources` | — |
| `private.support_response_due` | 1 | `202611260392_support_response_deadlines` | — |
| `private.track_support_response_wait` | 1 | `202611260392_support_response_deadlines` | — |
| `private.update_customer_reference` | — | — | `app/actions/customer-management.ts` |
| `private.usable_customer_email` | 1 | `202611260440_optional_customer_email` | — |
| `public.answer_customer_request` | 3 | `202611280500_restrict_customer_request_columns` | `app/actions/customer-requests.ts` |
| `public.apply_store_company_contact_import` | 1 | `202612040535_store_company_contacts` | `app/loja/clientes/empresas/actions.ts` |
| `public.apply_store_customer_import` | 4 | `202611270458_store_bulk_import` | `app/loja/clientes/importar/actions.ts` |
| `public.archive_network_notice` | 1 | `202611280514_network_notices` | `app/actions/network-notices.ts` |
| `public.cancel_store_announcement` | 2 | `202611280489_operator_announcement_page` | `app/actions/operator-edits.ts` |
| `public.claim_customer_notices` | 2 | `202611210224_notification_queue_reliability` | `lib/customer/notices.ts` |
| `public.claim_due_notification_jobs` | 10 | `202611280506_collection_live_payment_links` | `app/api/cron/notificacoes/route.ts` |
| `public.claim_push_due_reminder_jobs` | 2 | `202611260375_automatic_collection_calendar` | `lib/push/send.ts` |
| `public.claim_push_due_reminders` | 3 | `202611260375_automatic_collection_calendar` | — |
| `public.claim_store_terms_change_notice` | 1 | `202611260364_store_terms_notice_delivery` | `lib/contracts/store-terms-change-notice.ts` |
| `public.close_support_ticket` | 2 | `202611250275_store_staff_capabilities` | `app/actions/operations.ts` |
| `public.complete_store_incomplete_customer` | 1 | `202612080540_store_incomplete_customers` | `app/loja/clientes/incompletos/actions.ts` |
| `public.confirm_customer_registration` | 2 | `202611260284_customer_registration_documents` | `app/api/cliente/cadastro/route.ts` |
| `public.confirm_customer_verification` | 1 | `202611010033_requested_docs_receipts_upload_verify` | `app/actions/flow.ts` |
| `public.create_announcement` | 2 | `202611220233_operator_store_role_boundaries` | — |
| `public.create_network_notice` | 1 | `202611280514_network_notices` | `app/actions/network-notices.ts` |
| `public.create_scheduled_announcement` | 2 | `202611220233_operator_store_role_boundaries` | `app/actions/operator-tools.ts` |
| `public.customer_activity_preferences` | 2 | `202611090143_customer_timeline_read` | — |
| `public.customer_announcements_list` | 1 | `202611010049_wave5_improvements` | — |
| `public.customer_cancel_interest` | 1 | `202611090130_store_modules` | — |
| `public.customer_contact_info` | 1 | `202611060125_customer_contact_verification` | — |
| `public.customer_contact_locked` | 1 | `202611060119_crm_management_actions` | `app/loja/clientes/[id]/editar/page.tsx`, `app/operador/clientes/[id]/editar/page.tsx` |
| `public.customer_contact_prefs` | 1 | `202611010049_wave5_improvements` | — |
| `public.customer_contact_recovery_info` | 1 | `202611060125_customer_contact_verification` | — |
| `public.customer_create_request` | 5 | `202611260376_evolution_collection_replies` | — |
| `public.customer_data_export` | 3 | `202611260370_operator_export_permissions` | `app/operador/lgpd/exportar/route.ts` |
| `public.customer_interest_stores` | 1 | `202611090130_store_modules` | — |
| `public.customer_interests_list` | 1 | `202611090130_store_modules` | — |
| `public.customer_interests_page` | 1 | `202611090134_commercial_reporting` | — |
| `public.customer_latest_request` | 1 | `202611010046_wave3_improvements` | — |
| `public.customer_logout` | 1 | `202611010038_customer_app` | — |
| `public.customer_logout_others` | 1 | `202611010044_wave2_improvements` | — |
| `public.customer_manage_activity` | 1 | `202611060122_customer_organization_actions` | — |
| `public.customer_manage_request` | 1 | `202611060122_customer_organization_actions` | — |
| `public.customer_notices_list` | 1 | `202611040097_ux_customer` | — |
| `public.customer_overview` | 8 | `202611220243_installment_contract_consent_payments` | — |
| `public.customer_passkey_add` | 1 | `202611010051_profiles_branches_passkeys` | — |
| `public.customer_passkey_begin` | 1 | `202611010051_profiles_branches_passkeys` | — |
| `public.customer_passkey_remove` | 1 | `202611010051_profiles_branches_passkeys` | — |
| `public.customer_passkeys_list` | 1 | `202611010051_profiles_branches_passkeys` | — |
| `public.customer_purchase_extras` | 1 | `202611010046_wave3_improvements` | — |
| `public.customer_push_prefs` | 1 | `202611050118_customer_push_preferences` | — |
| `public.customer_push_subscribe` | 1 | `202611040076_push_subscriptions` | — |
| `public.customer_push_unsubscribe` | 1 | `202611040076_push_subscriptions` | — |
| `public.customer_rate_purchase` | 1 | `202611010044_wave2_improvements` | — |
| `public.customer_referrals` | 1 | `202611040079_customer_referrals` | — |
| `public.customer_request_details` | 2 | `202611060127_document_retention` | — |
| `public.customer_request_feedback` | 2 | `202611060122_customer_organization_actions` | — |
| `public.customer_request_history_pages` | 1 | `202611060126_support_pagination` | `app/operador/atendimentos/requests-view.tsx` |
| `public.customer_request_inbox_page` | 2 | `202611280500_restrict_customer_request_columns` | — |
| `public.customer_save_interest` | 1 | `202611090130_store_modules` | — |
| `public.customer_self_export` | 4 | `202611260426_customer_repurchase_consent` | — |
| `public.customer_set_contact_pref` | 2 | `202611260355_collection_contact_preferences` | — |
| `public.customer_set_push_pref` | 1 | `202611050118_customer_push_preferences` | — |
| `public.customer_timeline_inbox` | 1 | `202611090143_customer_timeline_read` | — |
| `public.customer_timeline_page` | 2 | `202611090143_customer_timeline_read` | — |
| `public.customer_timeline_read` | 1 | `202611090143_customer_timeline_read` | — |
| `public.dismiss_similar_customers` | 1 | `202611120172_sales_customers_module` | `app/actions/sales-customers.ts` |
| `public.duplicate_admin_announcement` | 2 | `202611280489_operator_announcement_page` | `app/actions/admin-management.ts` |
| `public.edit_customer_announcement` | 1 | `202611060121_admin_management_actions` | `app/actions/admin-management.ts` |
| `public.edit_store_announcement` | 2 | `202611280489_operator_announcement_page` | `app/actions/admin-management.ts` |
| `public.end_customer_registration` | 1 | `202611260283_customer_registration` | — |
| `public.expired_portal_store_contact` | 1 | `202611260377_expired_portal_store_contact` | — |
| `public.field_log_contact` | 1 | `202611090131_customer_field_modules` | `app/actions/customer-field-modules.ts` |
| `public.finish_customer_contact_change` | 1 | `202611060125_customer_contact_verification` | `app/actions/customer-contacts.ts` |
| `public.finish_customer_notice_delivery` | 1 | `202611210224_notification_queue_reliability` | `lib/customer/notices.ts` |
| `public.finish_notification_job` | 1 | `202610310001_initial` | `app/api/cron/notificacoes/route.ts` |
| `public.finish_push_due_reminder` | 1 | `202611210224_notification_queue_reliability` | `lib/push/send.ts` |
| `public.finish_store_terms_change_notice` | 1 | `202611260364_store_terms_notice_delivery` | `lib/contracts/store-terms-change-notice.ts` |
| `public.get_whatsapp_sender_config` | 1 | `202612040536_remove_whatsapp_sender` | `lib/whatsapp/evolution.ts` |
| `public.import_store_api_customers` | 1 | `202611270444_store_api_customer_write` | `lib/store/api-write.ts` |
| `public.manage_customer_registration` | 3 | `202611250275_store_staff_capabilities` | `app/actions/customer-management.ts` |
| `public.manage_customer_request` | 1 | `202611060122_customer_organization_actions` | `app/actions/request-management.ts` |
| `public.manage_own_notifications` | 1 | `202611060122_customer_organization_actions` | `app/actions/personal-organization.ts` |
| `public.manage_scheduled_notification` | 1 | `202611060120_financial_management_actions` | — |
| `public.manage_support_case` | 3 | `202611260392_support_response_deadlines` | `app/actions/operations.ts` |
| `public.mark_announcement_read` | 1 | `202611010041_operator_panel_features` | `app/actions/operator-tools.ts`, `app/actions/store-announcements.ts` |
| `public.mark_customer_contact_delivery` | 1 | `202611060125_customer_contact_verification` | `app/actions/customer-contacts.ts` |
| `public.mark_network_notice_read` | 1 | `202611280514_network_notices` | `app/actions/network-notices.ts` |
| `public.my_unit_requests` | 1 | `202611130186_multiple_units` | `app/unidades/page.tsx` |
| `public.network_notices_overview` | 1 | `202611280514_network_notices` | `app/unidades/recados/page.tsx` |
| `public.network_unit_contacts` | 1 | `202611300534_network_unit_contacts` | `app/unidades/dados/page.tsx` |
| `public.notify_scheduled_announcements` | 1 | `202611010044_wave2_improvements` | `app/api/cron/notificacoes/route.ts` |
| `public.open_support_case` | 2 | `202611250275_store_staff_capabilities` | `app/actions/operations.ts` |
| `public.open_support_ticket` | 2 | `202611250275_store_staff_capabilities` | `app/actions/credit-lists.ts` |
| `public.operator_announcement_page` | 1 | `202611280489_operator_announcement_page` | `app/operador/comunicados/page.tsx` |
| `public.operator_customer_contact_info` | 1 | `202611060125_customer_contact_verification` | `app/actions/customer-contacts.ts`, `app/operador/clientes/[id]/contatos/page.tsx` |
| `public.operator_customer_inbox_metrics` | 1 | `202611270466_operator_customer_inbox_metrics` | `app/operador/atendimentos/requests-view.tsx` |
| `public.operator_customer_list` | 6 | `202612200549_operator_customers_by_store` | `lib/operator/customers.ts` |
| `public.operator_customer_request_inbox` | 1 | `202611280499_operator_customer_request_inbox` | `app/operador/atendimentos/requests-view.tsx` |
| `public.operator_finance_customer` | 1 | `202611260468_operator_customer_search_privacy` | `app/operador/cpf/r/[ref]/page.tsx`, `app/operador/vendas/page.tsx` |
| `public.operator_function_reply_support` | 1 | `202611260464_scoped_operator_workspaces` | `app/operador/funcoes/actions.ts` |
| `public.operator_function_support` | 1 | `202611260464_scoped_operator_workspaces` | `app/operador/funcoes/page.tsx` |
| `public.operator_inbox_messages` | 1 | `202611010041_operator_panel_features` | `app/operador/caixa/inbox-view.tsx`, `lib/nav-counts.ts` |
| `public.operator_invalid_contacts` | 2 | `202611260440_optional_customer_email` | `app/operador/contatos-invalidos/page.tsx` |
| `public.operator_ratings_totals` | 1 | `202611260289_operator_ratings_totals` | `app/operador/avaliacoes/page.tsx` |
| `public.operator_search_customers` | 1 | `202611260468_operator_customer_search_privacy` | `app/operador/busca/search-results.tsx` |
| `public.operator_similar_customers` | 3 | `202611260461_customer_similarity_review` | — |
| `public.operator_update_customer_request` | 1 | `202611120167_operator_workflow` | `app/actions/customer-requests.ts`, `app/actions/inbox.ts` |
| `public.operator_update_support_ticket` | 3 | `202611260392_support_response_deadlines` | `app/actions/inbox.ts`, `app/actions/operations.ts` |
| `public.operator_whatsapp_sender_registry_managed` | 1 | `202612040536_remove_whatsapp_sender` | `app/actions/whatsapp.ts`, `app/operador/whatsapp/page.tsx` |
| `public.operator_whatsapp_senders` | 1 | `202611150197_whatsapp_sender_instances` | `app/actions/whatsapp.ts`, `app/operador/whatsapp/page.tsx` |
| `public.orphan_customer_attachment_objects` | 1 | `202611050113_customer_attachment_paths` | `app/api/cron/notificacoes/route.ts` |
| `public.orphan_support_attachment_objects` | 1 | `202611120179_privacy_cleanup` | `app/api/cron/notificacoes/route.ts` |
| `public.public_support_info` | 1 | `202611010046_wave3_improvements` | — |
| `public.purge_store_api_request_buckets` | 2 | `202611270443_store_api_product_write` | `app/api/cron/retencao/route.ts` |
| `public.push_subscribe` | 1 | `202611040076_push_subscriptions` | `app/actions/push.ts` |
| `public.record_provider_request` | 1 | `202611270478_provider_request_metrics` | `lib/provider-observability.ts` |
| `public.register_customer_attachment` | 3 | `202611050113_customer_attachment_paths` | — |
| `public.register_customer_attachment_version` | 3 | `202611260309_customer_attachment_preflight` | `lib/customer/attachment.ts` |
| `public.register_operator_request_attachment` | 2 | `202611120175_security_fixes` | `app/api/operador/atendimentos/anexo/route.ts` |
| `public.register_support_attachment` | 3 | `202611250275_store_staff_capabilities` | `lib/support-attachments.ts` |
| `public.remove_operator_whatsapp_sender` | 1 | `202612040536_remove_whatsapp_sender` | `app/actions/whatsapp.ts` |
| `public.reopen_support_ticket` | 3 | `202611250275_store_staff_capabilities` | `app/actions/operations.ts` |
| `public.reply_customer_rating` | 1 | `202611120173_growth_reports_module` | `app/actions/growth.ts` |
| `public.reply_support_case` | 1 | `202611250264_support_center` | `app/actions/operations.ts` |
| `public.reply_support_ticket` | 2 | `202611250275_store_staff_capabilities` | — |
| `public.request_reconciliation_link` | 3 | `202611260320_reconciliation_step_up` | `app/actions/reconciliation-resolution.ts` |
| `public.request_store_terms_closure` | 1 | `202611260365_store_terms_closure_requests` | `app/actions/store-terms-closure.ts` |
| `public.reserve_support_assistant` | 3 | `202611300530_store_assistant_all_members` | `app/actions/store-assistant.ts`, `app/actions/support-assistant.ts` |
| `public.retry_notification_job` | 4 | `202611210229_notification_unknown_no_retry` | `app/actions/applications.ts` |
| `public.save_customer_registration` | 3 | `202611250275_store_staff_capabilities` | `app/actions/customer-management.ts` |
| `public.save_message_template` | 2 | `202611010033_requested_docs_receipts_upload_verify` | `app/actions/operations.ts` |
| `public.save_operator_whatsapp_sender` | 3 | `202612040536_remove_whatsapp_sender` | `app/actions/whatsapp.ts` |
| `public.set_beneficiary_contact` | 4 | `202611110164_beneficiary_address` | `app/actions/fees.ts` |
| `public.set_platform_notice` | 1 | `202611010029_panel_improvements` | `app/actions/improvements.ts` |
| `public.set_store_notification_preference` | 1 | `202611260425_store_notification_preferences` | `app/loja/notificacoes/preferencias/actions.ts` |
| `public.set_store_whatsapp` | 1 | `202611040065_store_whatsapp` | `app/actions/store-edits.ts` |
| `public.start_customer_contact_change` | 2 | `202611260440_optional_customer_email` | `app/actions/customer-contacts.ts` |
| `public.start_customer_registration` | 1 | `202611260283_customer_registration` | — |
| `public.start_customer_verification` | 1 | `202611010033_requested_docs_receipts_upload_verify` | `app/actions/flow.ts` |
| `public.store_agenda_contact` | 2 | `202611250275_store_staff_capabilities` | `app/actions/panel-completion.ts` |
| `public.store_agenda_contact_history` | 1 | `202611090142_store_agenda_contacts` | `app/loja/agenda/page.tsx` |
| `public.store_customer_list` | 4 | `202611120177_store_saved_filters_groups` | `app/api/loja/home-insights/route.ts`, `app/loja/clientes/exportar/route.ts`, `app/loja/clientes/page.tsx` |
| `public.store_customer_neighborhoods` | 1 | `202611040073_store_customer_list` | `app/loja/clientes/page.tsx` |
| `public.store_customer_tag` | 2 | `202611250278_store_reporting_scopes` | `app/actions/wave2.ts` |
| `public.store_member_emails` | 3 | `202611280511_review_followups` | `app/actions/operator-tools.ts`, `app/loja/historico/page.tsx`, `app/loja/mural/page.tsx` +5 |
| `public.store_notification_preferences` | 1 | `202611260425_store_notification_preferences` | `app/loja/notificacoes/preferencias/page.tsx` |
| `public.store_notification_recipients` | 1 | `202611260425_store_notification_preferences` | `app/api/cron/notificacoes/route.ts`, `lib/push/send.ts` |
| `public.store_terms_closure_requests` | 2 | `202611260369_review_store_terms_closure` | `app/operador/configuracoes/contratos-loja/page.tsx` |
| `public.store_terms_notice_banner` | 1 | `202611260364_store_terms_notice_delivery` | `app/loja/layout.tsx` |
| `public.store_terms_upcoming_notice` | 1 | `202611260363_store_terms_upcoming_notice` | `app/loja/contratos/page.tsx` |
| `public.support_center_page` | 2 | `202611260392_support_response_deadlines` | `app/operador/suporte/operator-support-inbox.tsx`, `components/support-inbox.tsx` |
| `public.support_inbox_page` | 1 | `202611060126_support_pagination` | — |
| `public.support_response_deadline` | 1 | `202611260392_support_response_deadlines` | `components/support.tsx` |
| `public.unit_network_notices` | 1 | `202611280514_network_notices` | `app/loja/comunicados/page.tsx` |
| `public.update_customer_announcement` | 1 | `202611040064_operator_edit_undo` | `app/actions/operator-edits.ts` |
| `public.update_customer_reference` | 3 | `202611250275_store_staff_capabilities` | `app/actions/customer-management.ts` |
| `public.update_network_unit_contacts` | 1 | `202611300534_network_unit_contacts` | `app/actions/network-contacts.ts` |
| `public.update_store_announcement` | 2 | `202611280489_operator_announcement_page` | `app/actions/operator-edits.ts` |
| `public.update_store_contacts` | 1 | `202611260282_store_profile_contacts_only` | `app/actions/stores.ts` |

## Lojas, unidades e rede

| Função | Versões | Última migration | Chamada pelo app |
|---|---:|---|---|
| `private.accept_network_staff_invite` | 1 | `202611250276_network_staff` | — |
| `private.account_store_units` | 1 | `202611250274_store_network_access` | — |
| `private.active_unit` | 2 | `202611250274_store_network_access` | — |
| `private.administered_units` | 2 | `202611250274_store_network_access` | — |
| `private.apply_due_platform_tariff` | 1 | `202611260380_platform_tariff_vigency` | — |
| `private.apply_matrix_branch_signup` | 1 | `202611260412_matrix_branch_requests` | — |
| `private.apply_store_registration` | 4 | `202611220249_store_document_approval_lock` | — |
| `private.approve_financial_settings_before_tariff_vigency` | — | — | — |
| `private.assert_network_staff_grants` | 1 | `202611250276_network_staff` | — |
| `private.assert_primary_unit_admin` | 2 | `202611250274_store_network_access` | — |
| `private.assert_store_not_blocked` | 1 | `202610310013_setup_block_and_operator_whatsapp` | — |
| `private.assert_store_not_blocked_on_submit` | 1 | `202610310015_audit_fixes` | — |
| `private.assert_unit_admin` | 1 | `202611130189_unit_overview_team` | — |
| `private.assign_store_staff` | — | — | `app/actions/team.ts` |
| `private.available_store_terms_offer` | 3 | `202611260368_early_store_terms_acceptance` | — |
| `private.branch_team_editable_capabilities` | 1 | `202611260415_delegate_branch_team` | — |
| `private.check_store_terms_effective_on` | 2 | `202611260360_store_terms_release_sources` | — |
| `private.check_store_terms_offer_proof` | 1 | `202611260330_store_terms_representation` | — |
| `private.claim_network_staff_invite` | — | — | `app/actions/network-team.ts` |
| `private.clear_network_block` | 1 | `202612080537_network_staff_admin` | — |
| `private.consume_store_api_bucket` | 1 | `202611270440_store_api_auth` | — |
| `private.current_field_agent` | 1 | `202611030059_field_team` | — |
| `private.current_store_id` | 3 | `202611130186_multiple_units` | — |
| `private.delegated_branch_team_matrix` | 1 | `202611260415_delegate_branch_team` | — |
| `private.export_store_import_errors` | — | — | — |
| `private.field_can_see` | 1 | `202611030059_field_team` | — |
| `private.field_commercial_data` | 1 | `202611090140_module_exports` | — |
| `private.field_goal_activity_results` | — | — | — |
| `private.import_store_api_batch` | 1 | `202611270444_store_api_customer_write` | — |
| `private.install_store_terms_offers` | 2 | `202611260360_store_terms_release_sources` | — |
| `private.is_network_branch_manager` | 1 | `202612080537_network_staff_admin` | — |
| `private.is_store_admin` | 3 | `202611130186_multiple_units` | — |
| `private.is_unit_owner` | 1 | `202611130186_multiple_units` | — |
| `private.link_signup_revision` | 1 | `202611060121_admin_management_actions` | — |
| `private.lock_matrix_branch_parent` | 1 | `202611260412_matrix_branch_requests` | — |
| `private.matrix_branch_parent_ready` | 1 | `202611260412_matrix_branch_requests` | — |
| `private.network_report_units` | 1 | `202611260410_store_network_comparison_export` | — |
| `private.network_root_id` | 1 | `202611250274_store_network_access` | — |
| `private.network_staff_eligible` | 1 | `202611250276_network_staff` | — |
| `private.network_units` | 1 | `202611250274_store_network_access` | — |
| `private.notify_fee` | 1 | `202611010024_notification_center` | — |
| `private.notify_platform_tariff_release` | 1 | `202611260380_platform_tariff_vigency` | — |
| `private.notify_store` | 2 | `202611130186_multiple_units` | — |
| `private.operator_blocked_store_ids` | 1 | `202611270456_store_directory_billing_batch` | — |
| `private.owner_has_unit` | 1 | `202611130186_multiple_units` | — |
| `private.platform_tariff_keys` | 1 | `202611260380_platform_tariff_vigency` | — |
| `private.platform_tariff_periods` | 1 | `202611260380_platform_tariff_vigency` | — |
| `private.platform_tariff_values` | 1 | `202611260380_platform_tariff_vigency` | — |
| `private.platform_tariffs_conflict_with_terms` | 1 | `202611260380_platform_tariff_vigency` | — |
| `private.prepare_network_staff` | — | — | `app/actions/network-team.ts` |
| `private.prevent_published_store_terms_changes` | 1 | `202611260324_store_terms_evidence` | — |
| `private.protect_store_fee_batch` | 1 | `202611280484_store_fee_batch_reservation` | — |
| `private.ready_store_terms_units` | 1 | `202611260331_store_terms_unit_readiness` | — |
| `private.refuse_unit_correction_invite` | 1 | `202611130186_multiple_units` | — |
| `private.remove_network_staff` | — | — | `app/actions/network-team.ts` |
| `private.require_store_terms_administrator` | 1 | `202611260326_store_terms_publication` | — |
| `private.restart_monthly_fees_after_reactivation` | 1 | `202611260299_store_reactivation_fees` | — |
| `private.return_cancelled_phone_unit` | 1 | `202612100544_cellular_imei_reservations` | — |
| `private.save_network_staff` | — | — | `app/actions/network-team.ts` |
| `private.sell_reserved_phone_unit` | 1 | `202612100544_cellular_imei_reservations` | — |
| `private.set_platform_fees` | — | — | `app/actions/fees.ts` |
| `private.set_store_fees_with_setup` | — | — | `app/actions/compliance.ts` |
| `private.set_store_staff_active` | — | — | `app/actions/team.ts` |
| `private.set_store_staff_profile` | — | — | `app/actions/team.ts` |
| `private.set_unit_staff_profile` | — | — | `app/actions/team.ts` |
| `private.settle_store_fee_batch` | 1 | `202611280484_store_fee_batch_reservation` | — |
| `private.signup_token_hash` | 1 | `202611040100_store_signup_links` | — |
| `private.staff_can` | 1 | `202611250275_store_staff_capabilities` | — |
| `private.staff_state_after_account_status` | 1 | `202611250276_network_staff` | — |
| `private.store_agenda_context` | 2 | `202611250275_store_staff_capabilities` | — |
| `private.store_agenda_data` | 4 | `202611250275_store_staff_capabilities` | — |
| `private.store_api_read_unit` | 1 | `202611270442_store_api_resource_reads` | — |
| `private.store_benchmarks` | — | — | `app/api/loja/home-insights/route.ts`, `app/loja/relatorios/page.tsx` |
| `private.store_data_event_visible` | 1 | `202611250275_store_staff_capabilities` | — |
| `private.store_event_context` | 1 | `202612200548_store_event_visibility_context` | — |
| `private.store_event_visible` | 1 | `202612200548_store_event_visibility_context` | — |
| `private.store_fee_batch_summary` | 1 | `202611280484_store_fee_batch_reservation` | — |
| `private.store_goal_member_is_active` | 1 | `202611260430_store_reporting_team` | — |
| `private.store_insights` | — | — | `app/loja/desempenho/page.tsx`, `app/loja/tv/page.tsx` |
| `private.store_interests_data` | 2 | `202611250275_store_staff_capabilities` | — |
| `private.store_is_blocked` | 4 | `202611270456_store_directory_billing_batch` | — |
| `private.store_onboarding_progress` | 1 | `202611260391_store_onboarding_progress` | — |
| `private.store_portfolio_positions` | 1 | `202611260453_store_portfolio_history` | — |
| `private.store_reporting_team` | 1 | `202611260430_store_reporting_team` | `app/actions/store-tools.ts`, `app/loja/desempenho/exportar/route.ts`, `app/loja/desempenho/page.tsx` +1 |
| `private.store_sees_all` | 2 | `202611250275_store_staff_capabilities` | — |
| `private.store_terms_branch_candidates` | 1 | `202611260367_store_terms_branch_offers` | — |
| `private.store_terms_pdf_evidence` | 1 | `202611260334_store_terms_pdf_copy` | — |
| `private.store_terms_release_ready` | 3 | `202611260360_store_terms_release_sources` | — |
| `private.store_terms_required` | 2 | `202611260364_store_terms_notice_delivery` | `app/inicio/page.tsx`, `app/loja/layout.tsx`, `app/loja/solicitacoes/nova/page.tsx` |
| `private.store_terms_source_rows` | 1 | `202611260360_store_terms_release_sources` | — |
| `private.summary_store_scope` | 1 | `202610310008_cancellations_and_dashboards` | — |
| `private.unit_can` | 2 | `202611250275_store_staff_capabilities` | — |
| `private.unit_people` | 1 | `202611280511_review_followups` | — |
| `private.valid_store_api_key_scopes` | 2 | `202611300525_store_api_customers_installments` | — |
| `private.version_store_note_completion` | 1 | `202611260293_store_note_completion_undo` | — |
| `private.works_outside_network` | 1 | `202612080537_network_staff_admin` | — |
| `public.append_store_bulk_import` | 1 | `202611270458_store_bulk_import` | `app/actions/bulk-import.ts` |
| `public.apply_network_store_defaults` | 1 | `202611280515_network_store_defaults` | `app/actions/network-settings.ts` |
| `public.approve_store_signup` | 3 | `202611170201_branch_store_commerce_invites` | `app/actions/store-signup.ts` |
| `public.assign_store_membership` | 2 | `202611010025_operator_roles` | `app/actions/store-signup.ts`, `app/actions/stores.ts` |
| `public.assign_store_staff` | 3 | `202611260316_store_team_step_up` | `app/actions/team.ts` |
| `public.attach_store_signup_status_token` | 1 | `202611100150_store_signup_tracking` | `app/actions/store-signup.ts` |
| `public.available_phone_units` | 1 | `202612100544_cellular_imei_reservations` | `app/loja/solicitacoes/nova/page.tsx` |
| `public.begin_store_terms_signing` | 1 | `202611260327_store_terms_signing` | `app/actions/store-terms-signing.ts` |
| `public.branch_links_for_store` | 1 | `202611010052_branch_links_list` | `lib/operator/load-store.ts` |
| `public.can_edit_delegated_branch_team` | 1 | `202611260415_delegate_branch_team` | `app/loja/equipe/page.tsx` |
| `public.cancel_store_fee` | 2 | `202611010025_operator_roles` | `app/actions/fees.ts` |
| `public.capture_store_portfolio_months` | 1 | `202611260453_store_portfolio_history` | `app/api/cron/retencao/route.ts` |
| `public.claim_field_ficha_confirmation` | 1 | `202611280490_field_ficha_confirmation_claim` | `app/actions/field.ts` |
| `public.claim_network_staff_invite` | 2 | `202611260316_store_team_step_up` | `app/actions/network-team.ts` |
| `public.claim_store_fee_warnings` | 2 | `202611280511_review_followups` | `app/api/cron/notificacoes/route.ts` |
| `public.claim_store_terms_pdf_copy` | 1 | `202611260334_store_terms_pdf_copy` | `lib/contracts/store-terms-pdf-copy.ts` |
| `public.clear_store_signup_cnpj_card` | 1 | `202611050110_store_signup_document_retention` | `app/actions/store-signup.ts`, `app/actions/stores.ts` |
| `public.close_store_fee_batch` | 1 | `202611280484_store_fee_batch_reservation` | `lib/bank/store-fee-batch.ts` |
| `public.correct_open_store_fee` | 1 | `202611060120_financial_management_actions` | — |
| `public.create_store` | 2 | `202611010025_operator_roles` | `app/actions/stores.ts` |
| `public.create_store_api_key` | 1 | `202611260447_store_api_keys` | `app/loja/integracoes/actions.ts` |
| `public.create_store_signup_invite` | 1 | `202611040100_store_signup_links` | — |
| `public.create_targeted_store_signup_invite` | 2 | `202611250270_automotive_store_segments` | `app/actions/store-signup.ts` |
| `public.current_unit` | 2 | `202611250274_store_network_access` | `app/actions/units.ts`, `lib/auth/access.ts` |
| `public.export_store_import_error_report` | 1 | `202611270458_store_bulk_import` | `app/loja/importacoes/[id]/erros/route.ts` |
| `public.export_store_import_errors` | 3 | `202611270458_store_bulk_import` | — |
| `public.export_store_network` | 1 | `202611260410_store_network_comparison_export` | `app/unidades/resumo/exportar/route.ts` |
| `public.export_store_terms_acceptances` | 1 | `202611260362_store_terms_acceptance_export` | `app/operador/configuracoes/contratos-loja/exportar/route.ts` |
| `public.field_commercial_export` | 1 | `202611090140_module_exports` | — |
| `public.field_commercial_page` | 2 | `202611090140_module_exports` | `components/commercial-alerts.tsx`, `lib/customer-field-modules-data.ts` |
| `public.field_forms_page` | 3 | `202611260421_field_form_progress` | `app/rua/page.tsx` |
| `public.field_goal_results` | 3 | `202611260422_field_goal_targets` | `lib/field-goal-results-data.ts` |
| `public.field_modules_panel` | 1 | `202611090131_customer_field_modules` | — |
| `public.field_opportunity_submit` | 3 | `202611260280_field_company_intake` | `app/actions/customer-field-modules.ts` |
| `public.field_panel` | 3 | `202611090131_customer_field_modules` | `app/rua/page.tsx` |
| `public.field_save_goal` | 1 | `202611090131_customer_field_modules` | — |
| `public.field_save_goal_targets` | 1 | `202611260422_field_goal_targets` | `app/actions/customer-field-modules.ts` |
| `public.field_save_opportunity` | 1 | `202611090131_customer_field_modules` | `app/actions/customer-field-modules.ts` |
| `public.field_store_list` | 2 | `202611260280_field_company_intake` | `app/rua/nova/page.tsx`, `lib/customer-field-modules-data.ts` |
| `public.finish_store_terms_pdf_copy` | 1 | `202611260334_store_terms_pdf_copy` | `lib/contracts/store-terms-pdf-copy.ts` |
| `public.finish_store_terms_signing` | 2 | `202611260334_store_terms_pdf_copy` | `app/actions/store-terms-signing.ts` |
| `public.generate_monthly_fees` | 7 | `202611260380_platform_tariff_vigency` | `app/api/cron/notificacoes/route.ts` |
| `public.get_store_api_monthly_usage` | 1 | `202611270445_store_api_monthly_usage` | `app/loja/integracoes/page.tsx` |
| `public.install_store_terms_branch` | 1 | `202611260367_store_terms_branch_offers` | `app/actions/store-terms-branch.ts` |
| `public.list_store_api_changes` | 1 | `202611300528_store_api_change_feed` | `lib/store/api-read.ts` |
| `public.list_store_api_keys` | 1 | `202611260447_store_api_keys` | `app/loja/integracoes/page.tsx` |
| `public.list_store_api_resources` | 4 | `202611300527_store_import_services` | `lib/store/api-read.ts` |
| `public.lookup_store_api_resource` | 1 | `202611270442_store_api_resource_reads` | `lib/store/api-read.ts` |
| `public.mark_store_fee_paid` | 4 | `202611260336_dual_ledger_approval` | `app/actions/fees.ts` |
| `public.monthly_closing_by_store` | 3 | `202611260342_asaas_refund_monthly_closing` | `app/operador/fechamento/exportar/route.ts`, `app/operador/fechamento/page.tsx`, `app/operador/tesouraria/page.tsx` |
| `public.my_store_network` | 1 | `202611250274_store_network_access` | `app/actions/network-team.ts`, `app/inicio/matriz/route.ts`, `app/inicio/page.tsx` +12 |
| `public.my_units` | 2 | `202611250274_store_network_access` | `app/loja/layout.tsx`, `app/unidades/page.tsx`, `app/unidades/resumo/page.tsx` |
| `public.network_activity` | 2 | `202612160546_credcompras_name` | `app/unidades/equipe/store-panel.tsx` |
| `public.network_branch_team_managers` | 1 | `202611260415_delegate_branch_team` | `app/unidades/equipe/page.tsx` |
| `public.network_goals` | 1 | `202611280516_network_goals` | `app/unidades/metas/page.tsx` |
| `public.network_staff` | 1 | `202611250276_network_staff` | `app/unidades/equipe/page.tsx` |
| `public.network_staff_controls` | 1 | `202612080537_network_staff_admin` | `app/unidades/equipe/page.tsx` |
| `public.network_store_defaults` | 1 | `202611280515_network_store_defaults` | `app/unidades/padroes/page.tsx` |
| `public.network_team_counts` | 1 | `202612080537_network_staff_admin` | `app/unidades/equipe/page.tsx` |
| `public.notify_idle_store_onboarding` | 1 | `202611260391_store_onboarding_progress` | `app/api/cron/notificacoes/route.ts` |
| `public.operator_fee_months` | 1 | `202611260286_operator_scale` | — |
| `public.operator_field_summary` | 3 | `202611260298_field_commission_policy` | `app/operador/rua/page.tsx` |
| `public.operator_function_team` | 1 | `202611260463_scoped_operator_memberships` | `app/operador/equipe/funcoes/page.tsx` |
| `public.operator_inactive_monthly_fees` | 1 | `202611260299_store_reactivation_fees` | `app/operador/mensalidades/revisao/page.tsx` |
| `public.operator_set_field_goal` | 1 | `202611120173_growth_reports_module` | `app/actions/growth.ts` |
| `public.operator_store_directory_metrics` | 1 | `202611260286_operator_scale` | — |
| `public.operator_store_directory_snapshot` | 2 | `202611270456_store_directory_billing_batch` | `app/operador/lojas/page.tsx` |
| `public.operator_store_goals` | 1 | `202611010049_wave5_improvements` | `app/operador/saude-lojas/page.tsx` |
| `public.operator_store_network_admin` | 1 | `202611250274_store_network_access` | `lib/operator/load-store.ts` |
| `public.operator_store_onboarding_status` | 1 | `202611260391_store_onboarding_progress` | `app/operador/lojas/[id]/onboarding-progress.tsx` |
| `public.operator_store_signup_invitation` | 1 | `202611260373_store_signup_access_resend` | `app/actions/store-signup.ts`, `lib/operator/load-store.ts` |
| `public.operator_task_team_counts` | 4 | `202611120181_task_counts_done_week_visibility` | `app/operador/pendencias/page.tsx` |
| `public.operator_team` | 1 | `202611010025_operator_roles` | `app/operador/auditoria/page.tsx`, `app/operador/configuracoes/funcoes-em-teste/page.tsx`, `app/operador/configuracoes/historico/page.tsx` +6 |
| `public.owner_units_summary` | 1 | `202611130189_unit_overview_team` | `app/unidades/equipe/page.tsx`, `app/unidades/page.tsx`, `app/unidades/resumo/page.tsx` |
| `public.platform_tariff_schedule` | 1 | `202611260380_platform_tariff_vigency` | `app/operador/configuracoes/tarifas/page.tsx` |
| `public.prepare_network_staff` | 2 | `202611260316_store_team_step_up` | `app/actions/network-team.ts` |
| `public.prepare_store_bulk_import` | 1 | `202611270458_store_bulk_import` | `app/actions/bulk-import.ts` |
| `public.process_store_bulk_import_batch` | 1 | `202611270458_store_bulk_import` | `app/api/cron/importacoes/route.ts` |
| `public.propose_store_terms_publication` | 1 | `202611260326_store_terms_publication` | `app/actions/store-terms-publication.ts` |
| `public.public_partner_stores` | 1 | `202611010043_wave1_improvements` | — |
| `public.public_store_page` | 3 | `202611260386_public_simulation_limits` | — |
| `public.public_store_visit` | 2 | `202611260371_bound_public_store_visits` | `app/ficha/[slug]/store-form-visit.tsx` |
| `public.publish_store_terms` | 1 | `202611260326_store_terms_publication` | `app/actions/store-terms-publication.ts` |
| `public.queue_store_bulk_import` | 1 | `202611270458_store_bulk_import` | `app/actions/bulk-import.ts` |
| `public.read_store_bulk_import` | 1 | `202611270458_store_bulk_import` | `app/loja/importacoes/[id]/page.tsx` |
| `public.reanalyze_store_signup` | 1 | `202611060121_admin_management_actions` | `app/actions/admin-management.ts` |
| `public.reassign_field_seller` | 1 | `202611060120_financial_management_actions` | — |
| `public.register_store` | 1 | `202611010032_store_full_registration` | `app/actions/store-registration.ts` |
| `public.register_store_phone_unit` | 1 | `202612100544_cellular_imei_reservations` | `app/actions/catalog-management.ts` |
| `public.reject_store_signup` | 1 | `202611040100_store_signup_links` | `app/actions/store-signup.ts` |
| `public.remove_network_staff` | 2 | `202611260316_store_team_step_up` | `app/actions/network-team.ts` |
| `public.reopen_store_fee` | 1 | `202611040064_operator_edit_undo` | `app/actions/operator-edits.ts` |
| `public.reserve_store_fee_batch` | 1 | `202611280484_store_fee_batch_reservation` | `lib/bank/store-fee-batch.ts` |
| `public.reserve_store_terms_representation` | 1 | `202611260330_store_terms_representation` | `app/actions/store-terms-representation.ts` |
| `public.return_store_signup_for_correction` | 2 | `202611170201_branch_store_commerce_invites` | `app/actions/admin-management.ts` |
| `public.revoke_store_api_key` | 1 | `202611260447_store_api_keys` | `app/loja/integracoes/actions.ts` |
| `public.revoke_store_signup_invite` | 1 | `202611040100_store_signup_links` | `app/actions/store-signup.ts` |
| `public.save_network_staff` | 2 | `202611260316_store_team_step_up` | `app/actions/network-team.ts` |
| `public.save_operator_prospect` | 1 | `202611090129_operator_modules` | `app/actions/operator-modules.ts` |
| `public.save_store_import_column_model` | 2 | `202611260444_import_observations_and_source_lines` | `app/actions/import-column-models.ts` |
| `public.save_store_terms_pdf_copy` | 1 | `202611260334_store_terms_pdf_copy` | `lib/contracts/store-terms-pdf-copy.ts` |
| `public.save_store_unit_goals` | 1 | `202611260454_store_unit_goals` | `app/actions/unit-goals.ts` |
| `public.set_field_agent` | 2 | `202611060120_financial_management_actions` | `app/actions/field.ts` |
| `public.set_field_seller_rate` | 1 | `202611030060_field_team_coordinator` | `app/actions/field.ts` |
| `public.set_network_branch_team_delegation` | 1 | `202611260415_delegate_branch_team` | `app/actions/branch-team.ts` |
| `public.set_network_goal` | 1 | `202611280516_network_goals` | `app/actions/network-settings.ts` |
| `public.set_network_staff_active` | 1 | `202612080537_network_staff_admin` | `app/actions/network-team.ts` |
| `public.set_operation_goal` | 1 | `202611010048_wave4_improvements` | `app/actions/wave3.ts` |
| `public.set_platform_fees` | 7 | `202611260380_platform_tariff_vigency` | `app/actions/fees.ts` |
| `public.set_staff_visibility` | 2 | `202611210226_primary_store_team_admin` | `app/actions/store-tools.ts` |
| `public.set_store_active` | 2 | `202611010025_operator_roles` | `app/actions/stores.ts` |
| `public.set_store_active_reason` | 1 | `202611120171_stores_module` | `app/actions/stores.ts` |
| `public.set_store_fees` | 3 | `202611260344_dual_financial_settings` | — |
| `public.set_store_fees_with_setup` | 3 | `202611260344_dual_financial_settings` | `app/actions/compliance.ts` |
| `public.set_store_logo` | 1 | `202611120177_store_saved_filters_groups` | `app/actions/store-edits.ts` |
| `public.set_store_membership_active` | 3 | `202611250276_network_staff` | `app/actions/stores.ts` |
| `public.set_store_network_admin` | 1 | `202611250274_store_network_access` | `app/actions/operator-store-network.ts` |
| `public.set_store_notes` | 1 | `202611010029_panel_improvements` | `app/actions/improvements.ts` |
| `public.set_store_staff_active` | 4 | `202611260316_store_team_step_up` | `app/actions/team.ts` |
| `public.set_store_staff_profile` | 3 | `202611260316_store_team_step_up` | `app/actions/team.ts` |
| `public.set_store_unblock` | 1 | `202611010029_panel_improvements` | `app/actions/improvements.ts` |
| `public.set_unit_staff_profile` | 3 | `202611260316_store_team_step_up` | `app/actions/team.ts` |
| `public.stage_store_terms_release` | 1 | `202611260360_store_terms_release_sources` | `app/actions/store-terms-publication.ts` |
| `public.start_store_bulk_import` | 1 | `202611270458_store_bulk_import` | `app/actions/bulk-import.ts` |
| `public.store_agenda_export` | 2 | `202611250275_store_staff_capabilities` | — |
| `public.store_agenda_page` | 2 | `202611090140_module_exports` | `app/loja/agenda/page.tsx` |
| `public.store_approved_waiting_count` | 1 | `202611260393_store_approved_waiting_count` | `app/loja/tv/page.tsx` |
| `public.store_benchmarks` | 2 | `202611250278_store_reporting_scopes` | `app/api/loja/home-insights/route.ts`, `app/loja/relatorios/page.tsx` |
| `public.store_cash_forecast` | 2 | `202611280504_advance_payout_schedule` | `lib/store/cash-forecast.ts` |
| `public.store_commercial_alerts` | 2 | `202611250275_store_staff_capabilities` | `components/commercial-alerts.tsx`, `lib/nav-counts.ts` |
| `public.store_daily_cash` | 3 | `202611250275_store_staff_capabilities` | `app/loja/caixa/exportar/route.ts`, `app/loja/caixa/page.tsx` |
| `public.store_effective_fees` | 1 | `202611020054_wave8_compliance_controls` | `app/actions/applications.ts`, `app/loja/ajuda/page.tsx`, `app/loja/mensalidade/page.tsx` +3 |
| `public.store_feature_enabled` | 1 | `202611270436_feature_flags` | `lib/store/feature-flags.ts` |
| `public.store_fee_block_warning` | 1 | `202611040094_ux_payments` | `components/store/fee-block-banner.tsx` |
| `public.store_fill_time` | 1 | `202611040081_store_wave` | `app/loja/relatorios/page.tsx` |
| `public.store_finance_period` | 1 | `202611260403_store_finance_period` | `app/loja/financeiro/page.tsx` |
| `public.store_home_summary` | 1 | `202611040081_store_wave` | `lib/store/load-home.ts` |
| `public.store_insights` | 2 | `202611250278_store_reporting_scopes` | `app/loja/desempenho/page.tsx`, `app/loja/tv/page.tsx` |
| `public.store_interests_export` | 2 | `202611250275_store_staff_capabilities` | — |
| `public.store_interests_list` | 2 | `202611250275_store_staff_capabilities` | — |
| `public.store_interests_page` | 2 | `202611090140_module_exports` | `app/loja/orcamentos/[id]/pdf/route.ts`, `app/loja/orcamentos/page.tsx` |
| `public.store_money_summary` | 2 | `202611250275_store_staff_capabilities` | `lib/operator/load-store.ts` |
| `public.store_month_summary` | 4 | `202611260301_application_approval_expiry` | `app/api/cron/resumos/route.ts` |
| `public.store_monthly_fee_receipt` | 1 | `202611260407_store_monthly_fee_receipts` | `app/loja/mensalidade/[id]/recibo/route.ts` |
| `public.store_network_comparison` | 1 | `202611260410_store_network_comparison_export` | `app/unidades/network-overview.tsx` |
| `public.store_network_overview` | 1 | `202611250277_network_overview` | `app/unidades/network-overview.tsx` |
| `public.store_network_pending` | 1 | `202611280512_network_pending` | `app/unidades/equipe/page.tsx`, `app/unidades/page.tsx`, `app/unidades/pendencias/page.tsx` |
| `public.store_onboarding_status` | 1 | `202611260390_store_onboarding_payout_gate` | `app/loja/perfil/onboarding-card.tsx`, `lib/store/load-home.ts` |
| `public.store_pending_actions` | 1 | `202611040081_store_wave` | `lib/nav-counts.ts` |
| `public.store_portfolio_health` | 3 | `202611260301_application_approval_expiry` | — |
| `public.store_portfolio_history` | 1 | `202611260453_store_portfolio_history` | `lib/store/portfolio-history.ts` |
| `public.store_reporting_team` | 1 | `202611260430_store_reporting_team` | `app/actions/store-tools.ts`, `app/loja/desempenho/exportar/route.ts`, `app/loja/desempenho/page.tsx` +1 |
| `public.store_signup_invite_status` | 3 | `202611170201_branch_store_commerce_invites` | `app/actions/store-signup.ts` |
| `public.store_signup_public_status` | 1 | `202611100150_store_signup_tracking` | — |
| `public.store_team_is_centralized` | 1 | `202611250274_store_network_access` | `app/actions/team.ts`, `app/loja/equipe/page.tsx` |
| `public.store_team_performance` | 4 | `202611260430_store_reporting_team` | `app/loja/desempenho/exportar/route.ts`, `app/loja/desempenho/page.tsx` |
| `public.store_terms_branch_sources` | 1 | `202611260367_store_terms_branch_offers` | `app/actions/store-terms-branch.ts`, `app/operador/configuracoes/contratos-loja/filiais/page.tsx` |
| `public.store_terms_closure_context` | 2 | `202611260369_review_store_terms_closure` | `app/loja/contratos/page.tsx` |
| `public.store_terms_evidence_for_pdf` | 2 | `202611260334_store_terms_pdf_copy` | `app/api/contratos-loja/[id]/route.ts` |
| `public.store_terms_matrix_history` | 3 | `202611260368_early_store_terms_acceptance` | `app/loja/contratos/page.tsx` |
| `public.store_terms_publication_ready` | 1 | `202611260326_store_terms_publication` | `app/operador/configuracoes/contratos-loja/page.tsx` |
| `public.store_terms_release_sources` | 1 | `202611260360_store_terms_release_sources` | `app/actions/store-terms-publication.ts`, `app/operador/configuracoes/contratos-loja/page.tsx` |
| `public.store_terms_required` | 1 | `202611260328_require_current_store_terms` | `app/inicio/page.tsx`, `app/loja/layout.tsx`, `app/loja/solicitacoes/nova/page.tsx` |
| `public.store_terms_signing_context` | 2 | `202611260360_store_terms_release_sources` | `app/actions/store-terms-signing.ts`, `app/inicio/page.tsx`, `app/loja/contratos/page.tsx` |
| `public.store_unit_goals` | 1 | `202611260454_store_unit_goals` | `lib/store/unit-goals.ts` |
| `public.store_update_interest` | 2 | `202611250275_store_staff_capabilities` | `app/actions/store-modules.ts` |
| `public.stores_health` | 2 | `202611260301_application_approval_expiry` | `app/operador/saude-lojas/page.tsx` |
| `public.submit_matrix_branch_signup` | 1 | `202611260412_matrix_branch_requests` | — |
| `public.submit_store_signup` | 4 | `202611170201_branch_store_commerce_invites` | `app/actions/store-signup.ts` |
| `public.submit_store_signup_public` | 3 | `202611050111_store_signup_upload_reservations` | `app/actions/store-signup.ts` |
| `public.submit_store_terms_representation` | 1 | `202611260330_store_terms_representation` | `app/actions/store-terms-representation.ts` |
| `public.submit_unit_signup` | 1 | `202611130186_multiple_units` | — |
| `public.unit_staff_scope` | 1 | `202611130189_unit_overview_team` | `app/loja/equipe/page.tsx` |
| `public.unit_team_candidates` | 1 | `202611130189_unit_overview_team` | `app/loja/equipe/page.tsx` |
| `public.update_store_registration` | 1 | `202611010032_store_full_registration` | `app/actions/store-registration.ts` |
| `public.withdraw_store_terms_publication` | 1 | `202611260326_store_terms_publication` | `app/actions/store-terms-publication.ts` |

## Relatórios e indicadores

| Função | Versões | Última migration | Chamada pelo app |
|---|---:|---|---|
| `private.operator_portfolio_bucket` | 1 | `202611260456_operator_provision_policy` | — |
| `private.operator_portfolio_items` | 1 | `202611260456_operator_provision_policy` | — |
| `private.record_data_export` | — | — | `lib/csv.ts` |
| `private.record_previous_data_export` | — | — | — |
| `public.capture_operator_portfolio_months` | 1 | `202611260457_operator_portfolio_roll_rate` | `app/api/cron/retencao/route.ts` |
| `public.claim_monthly_report` | 2 | `202611060124_delivery_completion` | — |
| `public.claim_monthly_report_batch` | 3 | `202611280496_monthly_report_queue_health` | `app/api/cron/resumos/route.ts` |
| `public.commercial_funnel` | 2 | `202611250275_store_staff_capabilities` | `app/loja/funil-comercial/page.tsx`, `app/operador/funil-comercial/page.tsx` |
| `public.financial_report` | 3 | `202611040071_reverse_manual_payment` | `app/operador/painel/dashboard-view.tsx`, `app/operador/relatorios/exportar/route.ts`, `app/operador/relatorios/page.tsx` |
| `public.manage_report_preset` | 1 | `202611060122_customer_organization_actions` | `app/actions/personal-organization.ts` |
| `public.module_export` | 3 | `202611260423_store_aftersale_deadlines` | `lib/module-export-handler.ts` |
| `public.operator_dashboard` | 7 | `202611260301_application_approval_expiry` | `app/operador/painel/dashboard-view.tsx`, `app/operador/painel/exportar/route.ts` |
| `public.operator_deadline_summary` | 1 | `202611090144_deadlines_commissions` | `components/operator/admin-deadline-notice.tsx`, `components/operator/deadline-alerts.tsx` |
| `public.operator_insights` | 3 | `202611260301_application_approval_expiry` | `app/operador/indicadores/page.tsx` |
| `public.operator_monthly_series` | 2 | `202611260301_application_approval_expiry` | `app/operador/painel/dashboard-view.tsx`, `lib/operator/load-store.ts` |
| `public.operator_portfolio_report` | 1 | `202611260456_operator_provision_policy` | `lib/operator/portfolio-report.ts` |
| `public.operator_portfolio_roll_rate` | 1 | `202611260457_operator_portfolio_roll_rate` | `lib/operator/portfolio-roll-rate.ts` |
| `public.operator_reconciliation_summary` | 2 | `202611260295_uncertain_asaas_charge_recovery` | `app/operador/conciliacao/page.tsx`, `app/operador/painel/dashboard-view.tsx`, `lib/nav-counts.ts` |
| `public.operator_service_report` | 1 | `202611270446_operator_service_report` | `app/operador/relatorios/atendimentos/page.tsx` |
| `public.operator_treasury_summary` | 2 | `202611110163_advance_totals` | `app/operador/custos/page.tsx`, `app/operador/financeiro/page.tsx`, `app/operador/tesouraria/page.tsx` |
| `public.record_data_export` | 9 | `202611280485_operator_batch_billing_export_audit` | `lib/csv.ts` |
| `public.system_health` | 9 | `202611280496_monthly_report_queue_health` | `app/api/cron/saude/route.ts`, `app/operador/saude/health-view.tsx` |
| `public.vintage_report` | 1 | `202611010041_operator_panel_features` | — |

## Plataforma, filas e rotinas

| Função | Versões | Última migration | Chamada pelo app |
|---|---:|---|---|
| `private.apply_confirmed_bulk_import_batch` | 1 | `202611270458_store_bulk_import` | — |
| `private.cet_annual_rate` | 3 | `202611260332_customer_price_commission` | — |
| `private.effective_monthly_rate` | 1 | `202611010035_contract_legal_fields` | — |
| `private.feature_enabled` | 1 | `202611270436_feature_flags` | — |
| `private.guard_operator_task_queue` | 1 | `202611090136_operator_task_queue` | — |
| `private.lock_import_metadata` | 1 | `202611260418_import_job_storage` | — |
| `private.log_platform_settings_change` | 1 | `202611020054_wave8_compliance_controls` | — |
| `private.operator_queue_deadline_counts` | 1 | `202611260429_operator_queue_deadline_alerts` | — |
| `private.operator_task_queue_data` | 1 | `202611090141_task_protocols` | — |
| `private.owned_bulk_import` | 1 | `202611270458_store_bulk_import` | — |
| `private.queue_operator_alert` | 1 | `202610310013_setup_block_and_operator_whatsapp` | — |
| `private.rate_text` | 2 | `202611130185_unbounded_cet` | — |
| `private.require_settings_confirmation` | 1 | `202611260344_dual_financial_settings` | — |
| `private.revert_platform_settings` | — | — | `app/actions/settings-revert.ts` |
| `public.approve_financial_settings` | 2 | `202611260380_platform_tariff_vigency` | `app/actions/settings-revert.ts` |
| `public.cancel_due_channel_jobs` | 1 | `202610310014_whatsapp_offline_handling` | `app/api/cron/notificacoes/route.ts` |
| `public.claim_marketing_material_cleanup` | 1 | `202611060121_admin_management_actions` | `app/actions/admin-management.ts` |
| `public.claim_monthly_delivery` | 1 | `202611060124_delivery_completion` | — |
| `public.claim_operator_alerts` | 2 | `202610310015_audit_fixes` | `app/api/cron/notificacoes/route.ts` |
| `public.claim_promise_deliveries` | 3 | `202611260375_automatic_collection_calendar` | `app/api/cron/notificacoes/route.ts` |
| `public.claim_promise_reminders` | 2 | `202611060124_delivery_completion` | — |
| `public.edit_holiday` | 1 | `202611060121_admin_management_actions` | `app/actions/admin-management.ts` |
| `public.finish_marketing_material_cleanup` | 1 | `202611060121_admin_management_actions` | `app/actions/admin-management.ts` |
| `public.operator_analysis_queue` | 2 | `202612220558_online_form_application_conversion` | `lib/operator/load-queue.ts` |
| `public.operator_queue_deadline_alerts` | 1 | `202611260429_operator_queue_deadline_alerts` | `app/operador/equipe/cobranca/page.tsx` |
| `public.operator_set_feature_flag` | 2 | `202611270447_product_draft_abandonments` | `app/actions/feature-flags.ts` |
| `public.operator_settings_history` | 1 | `202611260372_operator_settings_history` | `app/operador/configuracoes/historico/page.tsx` |
| `public.operator_task_queue` | 2 | `202611090141_task_protocols` | `app/operador/pendencias/page.tsx` |
| `public.operator_task_queue_case` | 1 | `202611090141_task_protocols` | `app/operador/pendencias/page.tsx` |
| `public.operator_task_queue_complete` | 1 | `202611090136_operator_task_queue` | `app/actions/operator-task-queue.ts` |
| `public.operator_task_queue_save` | 1 | `202611090136_operator_task_queue` | `app/actions/operator-task-queue.ts` |
| `public.operator_task_queue_save_linked` | 1 | `202611090141_task_protocols` | `app/actions/operator-task-queue.ts` |
| `public.pending_financial_setting_approvals` | 1 | `202611260344_dual_financial_settings` | `app/operador/financeiro/aprovacoes/page.tsx` |
| `public.public_simulation_rates` | 2 | `202611260386_public_simulation_limits` | `app/loja/etiquetas/page.tsx` |
| `public.purge_expired_import_rows` | 1 | `202611260418_import_job_storage` | `lib/retention/worker.ts` |
| `public.record_heartbeat` | 2 | `202611010029_panel_improvements` | `app/api/cron/analise-ia/route.ts`, `app/api/cron/asaas-webhooks/route.ts`, `app/api/cron/boletos/route.ts` +11 |
| `public.revert_platform_settings` | 5 | `202611260380_platform_tariff_vigency` | `app/actions/settings-revert.ts` |
| `public.set_default_addon_rate` | 4 | `202611260344_dual_financial_settings` | — |
| `public.set_queue_pause` | 1 | `202611010044_wave2_improvements` | `app/actions/wave2.ts` |
| `public.set_referral_settings` | 1 | `202611040079_customer_referrals` | `app/actions/referrals.ts` |

## Outros

| Função | Versões | Última migration | Chamada pelo app |
|---|---:|---|---|
| `private.accept_operational_delivery` | 2 | `202611260353_sale_link_delivery_idempotency` | — |
| `private.assert_active_operator` | 1 | `202611120167_operator_workflow` | — |
| `private.before_reminder_days` | 1 | `202611290518_collection_ladder_eve` | — |
| `private.brl` | 1 | `202611010027_contract_money_format` | — |
| `private.bundle_quote` | 4 | `202611260322_sale_contract_late_rates` | — |
| `private.case_followup_balance` | 2 | `202611260322_sale_contract_late_rates` | — |
| `private.crm_can_manage` | 1 | `202611060119_crm_management_actions` | — |
| `private.guard_dual_approved_destination` | 1 | `202611260337_preserve_approved_payout_destination` | — |
| `private.guard_operator_task_protocol` | 1 | `202611090141_task_protocols` | — |
| `private.guard_retained_storage_path` | 1 | `202611060127_document_retention` | — |
| `private.is_operator` | 2 | `202611010019_mfa_enforcement` | — |
| `private.mark_entry_paid_before_dual` | — | — | — |
| `private.notify_operator_admins` | 1 | `202611020054_wave8_compliance_controls` | — |
| `private.notify_operators` | 2 | `202611260405_payout_disputes` | — |
| `private.open_financed_principal` | 1 | `202611260315_store_credit_portfolio` | — |
| `private.operational_delivery_due` | 1 | `202611060124_delivery_completion` | — |
| `private.operator_function_can` | 1 | `202611260463_scoped_operator_memberships` | — |
| `private.operator_protocol_context` | 1 | `202611090141_task_protocols` | — |
| `private.pct` | 1 | `202611010027_contract_money_format` | — |
| `private.portal_view_before_proof_gate` | 1 | `202611260322_sale_contract_late_rates` | — |
| `private.qualify_referral` | 1 | `202611040079_customer_referrals` | — |
| `private.reconciliation_items` | 8 | `202611260341_asaas_refund_reconciliation` | — |
| `private.reconciliation_target` | 1 | `202611060123_payment_completion` | — |
| `private.reserve_operational_delivery` | 1 | `202611060124_delivery_completion` | — |
| `private.same_owner` | 1 | `202611130186_multiple_units` | — |
| `private.set_auto_approval` | — | — | `app/actions/flow.ts` |
| `private.settle_entry` | 3 | `202611040071_reverse_manual_payment` | — |
| `private.snapshot_company_buyer` | 1 | `202611250271_company_buyer` | — |
| `private.touch_updated_at` | 1 | `202611300528_store_api_change_feed` | — |
| `private.valid_cnpj` | 2 | `202611030061_alphanumeric_cnpj` | — |
| `private.validate_company_buyer` | 1 | `202611250271_company_buyer` | — |
| `public.analysis_time_now` | 1 | `202611040091_ux_store` | `components/store/analysis-time.tsx` |
| `public.analyst_stats` | 1 | `202611010044_wave2_improvements` | `app/operador/indicadores/page.tsx`, `lib/operator/load-queue.ts` |
| `public.assign_operator` | 2 | `202611260313_operator_finance_access_step_up` | `app/actions/operator-team.ts` |
| `public.begin_marketing_material_deletion` | 1 | `202611060121_admin_management_actions` | `app/actions/admin-management.ts` |
| `public.begin_operational_delivery` | 1 | `202611060124_delivery_completion` | `lib/messages/operational.ts` |
| `public.case_followup_decide` | 1 | `202611090132_case_followup` | `app/actions/case-followup.ts` |
| `public.case_followup_history` | 1 | `202611090132_case_followup` | `app/operador/pos-venda/page.tsx` |
| `public.case_followup_record` | 1 | `202611090132_case_followup` | `app/actions/case-followup.ts` |
| `public.close_due_promises` | 1 | `202611040094_ux_payments` | `app/api/cron/notificacoes/route.ts` |
| `public.complete_reconciliation_link` | 1 | `202611060123_payment_completion` | `app/actions/reconciliation-resolution.ts` |
| `public.configure_operator_provision` | 1 | `202611260456_operator_provision_policy` | `app/actions/provision.ts` |
| `public.coordinator_save_seller` | 1 | `202611030060_field_team_coordinator` | `app/actions/field.ts` |
| `public.create_portal_link` | 5 | `202611250275_store_staff_capabilities` | `app/actions/portal.ts`, `app/actions/ux-wave.ts` |
| `public.edit_marketing_material` | 1 | `202611060121_admin_management_actions` | `app/actions/admin-management.ts` |
| `public.ensure_monthly_deliveries` | 1 | `202611060124_delivery_completion` | — |
| `public.expire_operational_deliveries` | 1 | `202611060124_delivery_completion` | `app/api/cron/notificacoes/route.ts` |
| `public.expire_operator_alerts` | 1 | `202610310014_whatsapp_offline_handling` | `app/api/cron/notificacoes/route.ts` |
| `public.finish_operational_delivery` | 1 | `202611060124_delivery_completion` | `lib/messages/operational.ts` |
| `public.finish_operator_alert` | 1 | `202610310013_setup_block_and_operator_whatsapp` | `app/api/cron/notificacoes/route.ts` |
| `public.inspect_reconciliation_link` | 2 | `202611260320_reconciliation_step_up` | `app/actions/reconciliation-resolution.ts` |
| `public.mark_entry_paid` | 5 | `202611260343_dual_manual_payment_writeoff` | `app/actions/payments.ts` |
| `public.monthly_closing` | 3 | `202611260342_asaas_refund_monthly_closing` | `app/operador/fechamento/exportar/route.ts`, `app/operador/fechamento/page.tsx` |
| `public.notify_broken_promises` | 1 | `202611010033_requested_docs_receipts_upload_verify` | `app/api/cron/notificacoes/route.ts` |
| `public.notify_due_tasks` | 3 | `202611120167_operator_workflow` | `app/api/cron/notificacoes/route.ts` |
| `public.notify_expiring_approvals` | 1 | `202611010043_wave1_improvements` | `app/api/cron/notificacoes/route.ts` |
| `public.operator_alert_phones` | 1 | `202610310013_setup_block_and_operator_whatsapp` | `app/actions/whatsapp.ts`, `app/api/cron/notificacoes/route.ts`, `app/api/cron/saude/route.ts` +1 |
| `public.operator_cash_forecast` | 1 | `202611010048_wave4_improvements` | `app/operador/tesouraria/page.tsx` |
| `public.operator_function_profile` | 1 | `202611260463_scoped_operator_memberships` | `lib/auth/access.ts` |
| `public.operator_receipt_components` | 1 | `202611260458_operator_receipt_components` | `lib/operator/receipt-components.ts` |
| `public.operator_reconciliation` | 1 | `202611040084_operator_wave` | `app/operador/caixa/inbox-view.tsx` |
| `public.operator_reconciliation_page` | 2 | `202611260295_uncertain_asaas_charge_recovery` | `app/operador/conciliacao/exportar/route.ts`, `app/operador/conciliacao/page.tsx` |
| `public.operator_referrals` | 2 | `202611260469_operator_cpf_export_boundary` | `app/operador/indicacoes/exportar/route.ts`, `app/operador/indicacoes/page.tsx` |
| `public.operator_treasury_horizons` | 2 | `202611280504_advance_payout_schedule` | `lib/operator/treasury-horizons.ts` |
| `public.passkey_lookup` | 1 | `202611010051_profiles_branches_passkeys` | `app/api/cliente/biometria/route.ts` |
| `public.pay_link_bundle` | 1 | `202611040094_ux_payments` | — |
| `public.pay_link_receipts` | 2 | `202611280506_collection_live_payment_links` | — |
| `public.pay_link_view` | 3 | `202611260322_sale_contract_late_rates` | — |
| `public.pending_ledger_approvals` | 2 | `202611260343_dual_manual_payment_writeoff` | `app/operador/financeiro/aprovacoes/page.tsx` |
| `public.portal_view` | 9 | `202611220243_installment_contract_consent_payments` | — |
| `public.public_legal_info` | 2 | `202611260388_public_company_address` | — |
| `public.public_referral_name` | 1 | `202611040079_customer_referrals` | — |
| `public.public_referral_program` | 1 | `202611040079_customer_referrals` | — |
| `public.publish_marketing_material` | 2 | `202611010050_wave6_improvements` | `app/actions/materials.ts` |
| `public.publish_optical_material_batch` | 1 | `202611150196_publish_optical_material_batch` | `app/actions/materials.ts` |
| `public.record_external_reconciliation` | 2 | `202611260320_reconciliation_step_up` | `app/actions/reconciliation-resolution.ts` |
| `public.record_referral` | 1 | `202611040079_customer_referrals` | `app/api/ficha/[slug]/route.ts` |
| `public.reserve_marketing_material_replacement` | 1 | `202611060121_admin_management_actions` | `app/actions/admin-management.ts` |
| `public.resolve_operational_delivery` | 1 | `202611060124_delivery_completion` | `app/actions/delivery-recovery.ts` |
| `public.revoke_portal_links` | 3 | `202611250275_store_staff_capabilities` | `app/actions/portal.ts` |
| `public.risk_concentration` | 1 | `202611010046_wave3_improvements` | `app/operador/indicadores/page.tsx` |
| `public.save_declared_expenses` | 2 | `202611250275_store_staff_capabilities` | — |
| `public.save_operator_expense` | 1 | `202611090129_operator_modules` | `app/actions/operator-modules.ts` |
| `public.set_approval_validity` | 2 | `202611260317_credit_policy_step_up` | `app/actions/flow.ts` |
| `public.set_auto_approval` | 3 | `202611260344_dual_financial_settings` | `app/actions/flow.ts` |
| `public.set_auto_assign` | 1 | `202611120168_credit_workflow` | `app/actions/credit-queue.ts` |
| `public.set_member_display_name` | 2 | `202611210226_primary_store_team_admin` | `app/actions/team.ts` |
| `public.set_operator_alert_phones` | 2 | `202611010025_operator_roles` | `app/actions/whatsapp.ts` |
| `public.set_referral_status` | 1 | `202611040079_customer_referrals` | `app/actions/referrals.ts` |
| `public.set_response_target` | 1 | `202611010041_operator_panel_features` | `app/actions/operator-tools.ts` |
| `public.set_service_hours` | 3 | `202611260305_mandatory_operator_mfa` | `app/actions/improvements.ts` |
