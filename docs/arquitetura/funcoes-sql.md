# Funções SQL por domínio

Gerado por `node scripts/sql-function-index.mjs` a partir de `supabase/baseline/schema.sql` (até `202612240560_drop_unused_functions.sql`). Não edite à mão.

- **Definição vigente:** o link de cada função abre `supabase/sql-functions/<schema>/<nome>.sql`. Para alterar, edite o arquivo e gere a migration com `node scripts/sql-function-files.mjs migration <nome> <schema.função>`.
- **Chamada pelo app:** arquivos de `src/` que usam `.rpc("nome")`. Vazio = chamada só pelo banco (gatilho, outra função, cron SQL) ou por `/api/v1` via outra função.
- **Última migration:** a mais recente que contém `create or replace function` dela; **versões** = quantas migrations a definiram.
- O domínio vem do nome da função (heurística); confira o corpo antes de concluir.

| Domínio | Funções | Chamadas pelo app |
|---|---:|---:|
| [Segurança, acesso e auditoria](#seguranca-acesso-e-auditoria) | 122 | 61 |
| [Antecipações e repasses](#antecipacoes-e-repasses) | 80 | 41 |
| [Cobrança, boletos e Pix](#cobranca-boletos-e-pix) | 264 | 136 |
| [Crédito e análise](#credito-e-analise) | 204 | 128 |
| [Vendas, contratos e catálogo](#vendas-contratos-e-catalogo) | 136 | 75 |
| [Clientes e atendimento](#clientes-e-atendimento) | 191 | 108 |
| [Lojas, unidades e rede](#lojas-unidades-e-rede) | 271 | 171 |
| [Relatórios e indicadores](#relatorios-e-indicadores) | 23 | 18 |
| [Plataforma, filas e rotinas](#plataforma-filas-e-rotinas) | 40 | 24 |
| [Outros](#outros) | 91 | 52 |
| **Total** | **1422** | **814** |

## Segurança, acesso e auditoria

| Função | Versões | Última migration | Chamada pelo app |
|---|---:|---|---|
| [`private.access_review_scope`](../../supabase/sql-functions/private/access_review_scope.sql) | 1 | `202611260431_periodic_access_reviews` | — |
| [`private.alert_security_event`](../../supabase/sql-functions/private/alert_security_event.sql) | 1 | `202611020054_wave8_compliance_controls` | — |
| [`private.alert_sensitive_audit`](../../supabase/sql-functions/private/alert_sensitive_audit.sql) | 3 | `202611040071_reverse_manual_payment` | — |
| [`private.anonymize_customer`](../../supabase/sql-functions/private/anonymize_customer.sql) | — | — | `app/actions/compliance.ts` |
| [`private.anonymize_customer_contact_history`](../../supabase/sql-functions/private/anonymize_customer_contact_history.sql) | 1 | `202611060125_customer_contact_verification` | — |
| [`private.anonymize_store_agenda_contacts`](../../supabase/sql-functions/private/anonymize_store_agenda_contacts.sql) | 1 | `202611090142_store_agenda_contacts` | — |
| [`private.anonymize_store_module_contacts`](../../supabase/sql-functions/private/anonymize_store_module_contacts.sql) | 1 | `202611090130_store_modules` | — |
| [`private.audit_admin_management`](../../supabase/sql-functions/private/audit_admin_management.sql) | 1 | `202611060121_admin_management_actions` | — |
| [`private.audit_import_legal_basis`](../../supabase/sql-functions/private/audit_import_legal_basis.sql) | 1 | `202611260418_import_job_storage` | — |
| [`private.audit_unit_access`](../../supabase/sql-functions/private/audit_unit_access.sql) | 1 | `202611130186_multiple_units` | — |
| [`private.bulk_import_access`](../../supabase/sql-functions/private/bulk_import_access.sql) | 1 | `202611270458_store_bulk_import` | — |
| [`private.case_followup_anonymize`](../../supabase/sql-functions/private/case_followup_anonymize.sql) | 1 | `202611090132_case_followup` | — |
| [`private.clear_repurchase_consents_on_identity_removal`](../../supabase/sql-functions/private/clear_repurchase_consents_on_identity_removal.sql) | 1 | `202611260426_customer_repurchase_consent` | — |
| [`private.close_pix_auto_operation_for_terminal_authorization`](../../supabase/sql-functions/private/close_pix_auto_operation_for_terminal_authorization.sql) | 1 | `202611220250_pix_automatic_authorization_claims` | — |
| [`private.current_store_access_terms`](../../supabase/sql-functions/private/current_store_access_terms.sql) | 2 | `202611260463_scoped_operator_memberships` | — |
| [`private.customer_agreement_pix_target_before_contract_consent`](../../supabase/sql-functions/private/customer_agreement_pix_target_before_contract_consent.sql) | — | — | — |
| [`private.customer_installment_bundle_before_contract_consent`](../../supabase/sql-functions/private/customer_installment_bundle_before_contract_consent.sql) | — | — | — |
| [`private.customer_installment_pix_target_before_contract_consent`](../../supabase/sql-functions/private/customer_installment_pix_target_before_contract_consent.sql) | — | — | — |
| [`private.customer_overview_before_entry_contract_consent`](../../supabase/sql-functions/private/customer_overview_before_entry_contract_consent.sql) | — | — | — |
| [`private.customer_sale_payoff_before_contract_consent`](../../supabase/sql-functions/private/customer_sale_payoff_before_contract_consent.sql) | — | — | — |
| [`private.customer_self_export_before_repurchase_consent`](../../supabase/sql-functions/private/customer_self_export_before_repurchase_consent.sql) | — | — | — |
| [`private.customer_session_cpf`](../../supabase/sql-functions/private/customer_session_cpf.sql) | 1 | `202611010038_customer_app` | — |
| [`private.customer_session_recent_for_contract`](../../supabase/sql-functions/private/customer_session_recent_for_contract.sql) | 1 | `202611260312_customer_contract_reconfirmation` | — |
| [`private.document_retention_candidates`](../../supabase/sql-functions/private/document_retention_candidates.sql) | 2 | `202611260301_application_approval_expiry` | — |
| [`private.field_module_access`](../../supabase/sql-functions/private/field_module_access.sql) | 1 | `202611090131_customer_field_modules` | — |
| [`private.field_native_module_access`](../../supabase/sql-functions/private/field_native_module_access.sql) | 1 | `202611090131_customer_field_modules` | — |
| [`private.grant_unit_staff_access`](../../supabase/sql-functions/private/grant_unit_staff_access.sql) | — | — | `app/actions/team.ts` |
| [`private.guard_active_sale_pix_automatic_authorization`](../../supabase/sql-functions/private/guard_active_sale_pix_automatic_authorization.sql) | 2 | `202611220243_installment_contract_consent_payments` | — |
| [`private.guard_document_retention`](../../supabase/sql-functions/private/guard_document_retention.sql) | 1 | `202611060127_document_retention` | — |
| [`private.link_store_retail_cash_session`](../../supabase/sql-functions/private/link_store_retail_cash_session.sql) | 1 | `202611260409_store_cash_register` | — |
| [`private.log_lgpd_management`](../../supabase/sql-functions/private/log_lgpd_management.sql) | 1 | `202611060121_admin_management_actions` | — |
| [`private.manual_writeoff_authorized`](../../supabase/sql-functions/private/manual_writeoff_authorized.sql) | 1 | `202611260321_manual_writeoff_step_up` | — |
| [`private.mfa_satisfied`](../../supabase/sql-functions/private/mfa_satisfied.sql) | 6 | `202611260467_preserve_store_owner_mfa` | — |
| [`private.monthly_factor`](../../supabase/sql-functions/private/monthly_factor.sql) | 1 | `202611010041_operator_panel_features` | — |
| [`private.operator_can`](../../supabase/sql-functions/private/operator_can.sql) | 1 | `202611010025_operator_roles` | — |
| [`private.operator_can_read_credit_documents`](../../supabase/sql-functions/private/operator_can_read_credit_documents.sql) | 1 | `202611260462_operator_credit_file_boundary` | — |
| [`private.portal_agreement_pix_target_before_contract_consent`](../../supabase/sql-functions/private/portal_agreement_pix_target_before_contract_consent.sql) | — | — | — |
| [`private.portal_installment_pix_target_before_contract_consent`](../../supabase/sql-functions/private/portal_installment_pix_target_before_contract_consent.sql) | — | — | — |
| [`private.portal_view_before_entry_contract_consent`](../../supabase/sql-functions/private/portal_view_before_entry_contract_consent.sql) | — | — | — |
| [`private.product_event_store_role`](../../supabase/sql-functions/private/product_event_store_role.sql) | 1 | `202611270438_credit_product_events` | — |
| [`private.recent_mfa`](../../supabase/sql-functions/private/recent_mfa.sql) | 1 | `202611260307_data_export_audit` | — |
| [`private.record_store_access_terms_identity`](../../supabase/sql-functions/private/record_store_access_terms_identity.sql) | 1 | `202611260366_responsibility_access_terms` | — |
| [`private.retention_charge_cpf`](../../supabase/sql-functions/private/retention_charge_cpf.sql) | 1 | `202611060127_document_retention` | — |
| [`private.retention_customer_protected`](../../supabase/sql-functions/private/retention_customer_protected.sql) | 1 | `202611060127_document_retention` | — |
| [`private.retention_last_activity`](../../supabase/sql-functions/private/retention_last_activity.sql) | 1 | `202611060127_document_retention` | — |
| [`private.retention_row_cpf`](../../supabase/sql-functions/private/retention_row_cpf.sql) | 1 | `202611060127_document_retention` | — |
| [`private.retention_storage_cpf`](../../supabase/sql-functions/private/retention_storage_cpf.sql) | 1 | `202611060127_document_retention` | — |
| [`private.revoke_unit_staff_access`](../../supabase/sql-functions/private/revoke_unit_staff_access.sql) | — | — | `app/actions/team.ts` |
| [`private.serialize_customer_session_creation`](../../supabase/sql-functions/private/serialize_customer_session_creation.sql) | 1 | `202611060125_customer_contact_verification` | — |
| [`private.set_store_staff_permissions`](../../supabase/sql-functions/private/set_store_staff_permissions.sql) | — | — | `app/actions/team.ts` |
| [`private.store_account_requires_mfa`](../../supabase/sql-functions/private/store_account_requires_mfa.sql) | 1 | `202611260311_mandatory_store_owner_mfa` | — |
| [`private.store_can`](../../supabase/sql-functions/private/store_can.sql) | 4 | `202611250275_store_staff_capabilities` | — |
| [`private.store_module_access`](../../supabase/sql-functions/private/store_module_access.sql) | 1 | `202611250275_store_staff_capabilities` | — |
| [`private.unit_role`](../../supabase/sql-functions/private/unit_role.sql) | 2 | `202611250274_store_network_access` | — |
| [`private.unit_staff_role`](../../supabase/sql-functions/private/unit_staff_role.sql) | 1 | `202611130189_unit_overview_team` | — |
| [`private.valid_staff_permissions`](../../supabase/sql-functions/private/valid_staff_permissions.sql) | 2 | `202611260419_store_product_import` | — |
| [`public.accept_store_access_terms`](../../supabase/sql-functions/public/accept_store_access_terms.sql) | 1 | `202611260366_responsibility_access_terms` | `app/actions/store-access-terms.ts` |
| [`public.access_review_status`](../../supabase/sql-functions/public/access_review_status.sql) | 1 | `202611260431_periodic_access_reviews` | `lib/access-review.ts` |
| [`public.access_store_terms_representation`](../../supabase/sql-functions/public/access_store_terms_representation.sql) | 1 | `202611260330_store_terms_representation` | `app/api/operador/lojas/poderes/[id]/route.ts` |
| [`public.anonymize_customer`](../../supabase/sql-functions/public/anonymize_customer.sql) | 2 | `202611060122_customer_organization_actions` | `app/actions/compliance.ts` |
| [`public.application_document_access`](../../supabase/sql-functions/public/application_document_access.sql) | 5 | `202612160546_credcompras_name` | `lib/operator/load-application.ts`, `lib/store/load-application.ts` |
| [`public.approve_document_retention_batch`](../../supabase/sql-functions/public/approve_document_retention_batch.sql) | 1 | `202611060127_document_retention` | `app/actions/document-retention.ts` |
| [`public.attach_pix_automatic_entry_authorization`](../../supabase/sql-functions/public/attach_pix_automatic_entry_authorization.sql) | 1 | `202611210215_entry_pix_writeoff_serialization` | `lib/bank/pix-automatic.ts` |
| [`public.audit_bureau_consultation_access_v2`](../../supabase/sql-functions/public/audit_bureau_consultation_access_v2.sql) | 2 | `202611250275_store_staff_capabilities` | — |
| [`public.audit_customer_contract_access`](../../supabase/sql-functions/public/audit_customer_contract_access.sql) | 1 | `202611220245_customer_contract_pdf_access_audit` | `app/api/cliente/contrato/[saleId]/route.ts`, `app/c/[token]/contrato/route.ts` |
| [`public.audit_document_access`](../../supabase/sql-functions/public/audit_document_access.sql) | 3 | `202611260462_operator_credit_file_boundary` | `app/api/documentos/[id]/route.ts` |
| [`public.audit_sale_contract_access`](../../supabase/sql-functions/public/audit_sale_contract_access.sql) | 4 | `202612180547_contract_access_audit_dedupe` | — |
| [`public.audit_store_signup_document_access`](../../supabase/sql-functions/public/audit_store_signup_document_access.sql) | 2 | `202611050110_store_signup_document_retention` | `app/api/operador/cadastros/[id]/cartao-cnpj/route.ts` |
| [`public.authorize_customer_contact_recovery`](../../supabase/sql-functions/public/authorize_customer_contact_recovery.sql) | 1 | `202611060125_customer_contact_verification` | `app/actions/customer-contacts.ts` |
| [`public.authorize_manual_payment_writeoff`](../../supabase/sql-functions/public/authorize_manual_payment_writeoff.sql) | 3 | `202611260343_dual_manual_payment_writeoff` | `lib/bank/manual-writeoff.ts` |
| [`public.authorize_operator_function_audit_document`](../../supabase/sql-functions/public/authorize_operator_function_audit_document.sql) | 1 | `202611260464_scoped_operator_workspaces` | `app/api/operador/auditoria/documento/[id]/route.ts` |
| [`public.authorize_store_api_request`](../../supabase/sql-functions/public/authorize_store_api_request.sql) | 1 | `202611270440_store_api_auth` | `lib/store/api-auth.ts` |
| [`public.claim_document_retention`](../../supabase/sql-functions/public/claim_document_retention.sql) | 1 | `202611060127_document_retention` | `lib/retention/worker.ts` |
| [`public.claim_network_password_reset`](../../supabase/sql-functions/public/claim_network_password_reset.sql) | 1 | `202612080537_network_staff_admin` | `app/actions/network-team.ts` |
| [`public.configure_document_retention`](../../supabase/sql-functions/public/configure_document_retention.sql) | 1 | `202611060127_document_retention` | `app/actions/document-retention.ts` |
| [`public.consume_customer_login_origin`](../../supabase/sql-functions/public/consume_customer_login_origin.sql) | 3 | `202611260304_public_application_rate_limits` | `lib/customer/request-origin.ts` |
| [`public.correct_lgpd_request`](../../supabase/sql-functions/public/correct_lgpd_request.sql) | 1 | `202611060121_admin_management_actions` | `app/actions/admin-management.ts` |
| [`public.create_upload_session`](../../supabase/sql-functions/public/create_upload_session.sql) | 2 | `202611250275_store_staff_capabilities` | `app/actions/flow.ts` |
| [`public.customer_attachment_access`](../../supabase/sql-functions/public/customer_attachment_access.sql) | 2 | `202611060127_document_retention` | `app/api/cliente/anexo/[id]/route.ts` |
| [`public.customer_lgpd_request`](../../supabase/sql-functions/public/customer_lgpd_request.sql) | 1 | `202611020054_wave8_compliance_controls` | — |
| [`public.customer_lgpd_requests`](../../supabase/sql-functions/public/customer_lgpd_requests.sql) | 1 | `202611020054_wave8_compliance_controls` | — |
| [`public.customer_login_contacts`](../../supabase/sql-functions/public/customer_login_contacts.sql) | 2 | `202611260440_optional_customer_email` | `app/api/cliente/codigo/route.ts`, `app/api/cliente/entrar/route.ts`, `app/api/cliente/link/route.ts` |
| [`public.customer_registration_session`](../../supabase/sql-functions/public/customer_registration_session.sql) | 1 | `202611260283_customer_registration` | — |
| [`public.customer_repurchase_consents`](../../supabase/sql-functions/public/customer_repurchase_consents.sql) | 1 | `202611260426_customer_repurchase_consent` | — |
| [`public.customer_session_lifetime`](../../supabase/sql-functions/public/customer_session_lifetime.sql) | 1 | `202611040097_ux_customer` | `lib/customer/session.ts` |
| [`public.customer_session_revoke`](../../supabase/sql-functions/public/customer_session_revoke.sql) | 1 | `202611040097_ux_customer` | — |
| [`public.customer_sessions_list`](../../supabase/sql-functions/public/customer_sessions_list.sql) | 2 | `202611040097_ux_customer` | — |
| [`public.customer_set_repurchase_consent`](../../supabase/sql-functions/public/customer_set_repurchase_consent.sql) | 1 | `202611260426_customer_repurchase_consent` | — |
| [`public.document_retention_preview`](../../supabase/sql-functions/public/document_retention_preview.sql) | 1 | `202611060127_document_retention` | `app/operador/configuracoes/documentos/page.tsx` |
| [`public.end_network_staff_sessions`](../../supabase/sql-functions/public/end_network_staff_sessions.sql) | 1 | `202612080537_network_staff_admin` | `app/actions/network-team.ts` |
| [`public.end_user_sessions`](../../supabase/sql-functions/public/end_user_sessions.sql) | 2 | `202611210226_primary_store_team_admin` | `app/actions/compliance.ts`, `app/actions/team.ts` |
| [`public.finish_document_retention`](../../supabase/sql-functions/public/finish_document_retention.sql) | 1 | `202611060127_document_retention` | `lib/retention/worker.ts` |
| [`public.grant_branch_access`](../../supabase/sql-functions/public/grant_branch_access.sql) | 2 | `202611120176_staff_permissions` | `app/actions/wave6.ts` |
| [`public.grant_unit_staff_access`](../../supabase/sql-functions/public/grant_unit_staff_access.sql) | 3 | `202611260316_store_team_step_up` | `app/actions/team.ts` |
| [`public.mfa_message_target`](../../supabase/sql-functions/public/mfa_message_target.sql) | 1 | `202611110161_mfa_message_channel` | `app/api/webhooks/auth-sms/route.ts` |
| [`public.notify_lgpd_due`](../../supabase/sql-functions/public/notify_lgpd_due.sql) | 1 | `202611020054_wave8_compliance_controls` | `app/api/cron/notificacoes/route.ts` |
| [`public.operator_function_audit`](../../supabase/sql-functions/public/operator_function_audit.sql) | 1 | `202611260464_scoped_operator_workspaces` | `app/operador/funcoes/page.tsx` |
| [`public.operator_mfa_required`](../../supabase/sql-functions/public/operator_mfa_required.sql) | 3 | `202611260463_scoped_operator_memberships` | `app/actions/field.ts`, `app/actions/operator-team.ts`, `app/actions/stores.ts` +1 |
| [`public.passkey_login`](../../supabase/sql-functions/public/passkey_login.sql) | 1 | `202611010051_profiles_branches_passkeys` | `app/api/cliente/biometria/route.ts` |
| [`public.passkey_login_challenge`](../../supabase/sql-functions/public/passkey_login_challenge.sql) | 1 | `202611010051_profiles_branches_passkeys` | `app/api/cliente/biometria/route.ts` |
| [`public.read_audited_sale_contract`](../../supabase/sql-functions/public/read_audited_sale_contract.sql) | 1 | `202611280509_audited_sale_contract_fields` | `app/actions/store-tools.ts`, `app/api/contratos/[saleId]/route.ts`, `lib/operator/load-application.ts` +1 |
| [`public.record_access_review`](../../supabase/sql-functions/public/record_access_review.sql) | 1 | `202611260431_periodic_access_reviews` | `app/actions/access-review.ts` |
| [`public.register_upload_session_file`](../../supabase/sql-functions/public/register_upload_session_file.sql) | 3 | `202612220558_online_form_application_conversion` | `app/api/enviar/[token]/route.ts` |
| [`public.reset_user_mfa`](../../supabase/sql-functions/public/reset_user_mfa.sql) | 1 | `202611010029_panel_improvements` | `app/actions/improvements.ts` |
| [`public.revoke_branch_access`](../../supabase/sql-functions/public/revoke_branch_access.sql) | 1 | `202611010051_profiles_branches_passkeys` | `app/actions/wave6.ts` |
| [`public.revoke_unit_staff_access`](../../supabase/sql-functions/public/revoke_unit_staff_access.sql) | 3 | `202611260316_store_team_step_up` | `app/actions/team.ts` |
| [`public.save_delegated_branch_staff_permissions`](../../supabase/sql-functions/public/save_delegated_branch_staff_permissions.sql) | 1 | `202611260415_delegate_branch_team` | `app/actions/branch-team.ts` |
| [`public.set_operator_access`](../../supabase/sql-functions/public/set_operator_access.sql) | 2 | `202611260313_operator_finance_access_step_up` | `app/actions/operator-team.ts` |
| [`public.set_operator_function_access`](../../supabase/sql-functions/public/set_operator_function_access.sql) | 1 | `202611260463_scoped_operator_memberships` | `app/operador/equipe/funcoes/actions.ts` |
| [`public.set_store_staff_permissions`](../../supabase/sql-functions/public/set_store_staff_permissions.sql) | 3 | `202611260316_store_team_step_up` | `app/actions/team.ts` |
| [`public.start_customer_login`](../../supabase/sql-functions/public/start_customer_login.sql) | 4 | `202611260308_customer_daily_code_attempts` | `app/api/cliente/codigo/route.ts` |
| [`public.start_customer_login_link`](../../supabase/sql-functions/public/start_customer_login_link.sql) | 2 | `202611050112_customer_login_rate_limit_lock` | `app/api/cliente/link/route.ts` |
| [`public.store_access_terms_context`](../../supabase/sql-functions/public/store_access_terms_context.sql) | 1 | `202611260366_responsibility_access_terms` | `app/entrar/termo-de-acesso/page.tsx` |
| [`public.store_access_terms_required`](../../supabase/sql-functions/public/store_access_terms_required.sql) | 1 | `202611260366_responsibility_access_terms` | `lib/auth/access.ts` |
| [`public.store_member_access`](../../supabase/sql-functions/public/store_member_access.sql) | 2 | `202611280511_review_followups` | `app/actions/team.ts`, `app/loja/equipe/page.tsx` |
| [`public.store_network_fee_pix_access`](../../supabase/sql-functions/public/store_network_fee_pix_access.sql) | 1 | `202611280484_store_fee_batch_reservation` | `app/unidades/network-overview.tsx` |
| [`public.store_owner_mfa_required`](../../supabase/sql-functions/public/store_owner_mfa_required.sql) | 1 | `202611260311_mandatory_store_owner_mfa` | `app/actions/account-security.ts`, `app/entrar/ativar/page.tsx`, `lib/auth/access.ts` |
| [`public.unit_linked_access`](../../supabase/sql-functions/public/unit_linked_access.sql) | 1 | `202611130188_unit_linked_access` | `app/loja/equipe/page.tsx` |
| [`public.upload_session_info`](../../supabase/sql-functions/public/upload_session_info.sql) | 2 | `202611260280_field_company_intake` | `app/api/enviar/[token]/route.ts`, `app/rua/nova/page.tsx` |
| [`public.user_recent_sessions`](../../supabase/sql-functions/public/user_recent_sessions.sql) | 1 | `202611010029_panel_improvements` | `app/operador/equipe/page.tsx`, `app/operador/seguranca/page.tsx` |
| [`public.verify_customer_login`](../../supabase/sql-functions/public/verify_customer_login.sql) | 2 | `202611260308_customer_daily_code_attempts` | `app/api/cliente/entrar/route.ts` |
| [`public.verify_customer_login_link`](../../supabase/sql-functions/public/verify_customer_login_link.sql) | 1 | `202611040097_ux_customer` | `app/api/cliente/link/route.ts` |

## Antecipações e repasses

| Função | Versões | Última migration | Chamada pelo app |
|---|---:|---|---|
| [`private.advance_after_contract`](../../supabase/sql-functions/private/advance_after_contract.sql) | 1 | `202611100153_store_advance` | — |
| [`private.advance_after_entry`](../../supabase/sql-functions/private/advance_after_entry.sql) | 1 | `202611100153_store_advance` | — |
| [`private.apply_payout_batch_status`](../../supabase/sql-functions/private/apply_payout_batch_status.sql) | 1 | `202611040094_ux_payments` | — |
| [`private.apply_store_advance_approval`](../../supabase/sql-functions/private/apply_store_advance_approval.sql) | 1 | `202611270457_advance_second_approval_batch` | — |
| [`private.block_payout_during_sale_cancellation`](../../supabase/sql-functions/private/block_payout_during_sale_cancellation.sql) | 1 | `202611220241_sale_cancellation_asaas_guard` | — |
| [`private.cancel_advance_with_sale`](../../supabase/sql-functions/private/cancel_advance_with_sale.sql) | 1 | `202611100153_store_advance` | — |
| [`private.cancel_unsent_payouts`](../../supabase/sql-functions/private/cancel_unsent_payouts.sql) | 2 | `202611130184_audit_fixes` | — |
| [`private.capture_advance_destination`](../../supabase/sql-functions/private/capture_advance_destination.sql) | 1 | `202611280505_auto_approve_store_advances` | — |
| [`private.create_sale_advance`](../../supabase/sql-functions/private/create_sale_advance.sql) | 2 | `202611280504_advance_payout_schedule` | — |
| [`private.customer_transfer_matrix`](../../supabase/sql-functions/private/customer_transfer_matrix.sql) | 1 | `202611260414_network_customer_transfer` | — |
| [`private.freeze_asaas_transfer_fee`](../../supabase/sql-functions/private/freeze_asaas_transfer_fee.sql) | 1 | `202611090129_operator_modules` | — |
| [`private.guard_imei_stock_transfer`](../../supabase/sql-functions/private/guard_imei_stock_transfer.sql) | 1 | `202612100544_cellular_imei_reservations` | — |
| [`private.guard_payout_dispute_workflow`](../../supabase/sql-functions/private/guard_payout_dispute_workflow.sql) | 1 | `202611260405_payout_disputes` | — |
| [`private.net_payout_cents`](../../supabase/sql-functions/private/net_payout_cents.sql) | 1 | `202610310010_commission_and_monthly_fee` | — |
| [`private.notice_payout_completed`](../../supabase/sql-functions/private/notice_payout_completed.sql) | 1 | `202611040094_ux_payments` | — |
| [`private.notify_payout`](../../supabase/sql-functions/private/notify_payout.sql) | 1 | `202611010024_notification_center` | — |
| [`private.notify_payout_destination`](../../supabase/sql-functions/private/notify_payout_destination.sql) | 1 | `202611010029_panel_improvements` | — |
| [`private.payout_search_data`](../../supabase/sql-functions/private/payout_search_data.sql) | 3 | `202611250275_store_staff_capabilities` | — |
| [`private.preserve_asaas_transfer_end_to_end`](../../supabase/sql-functions/private/preserve_asaas_transfer_end_to_end.sql) | 1 | `202611260406_asaas_payout_receipts` | — |
| [`private.propagate_parent_payout_destination`](../../supabase/sql-functions/private/propagate_parent_payout_destination.sql) | 1 | `202611170201_branch_store_commerce_invites` | — |
| [`private.recheck_retried_advance_approval`](../../supabase/sql-functions/private/recheck_retried_advance_approval.sql) | 2 | `202611280505_auto_approve_store_advances` | — |
| [`private.require_verified_store_payout_for_sale`](../../supabase/sql-functions/private/require_verified_store_payout_for_sale.sql) | 1 | `202611260390_store_onboarding_payout_gate` | — |
| [`private.set_initial_store_payout_destination`](../../supabase/sql-functions/private/set_initial_store_payout_destination.sql) | — | — | — |
| [`private.skip_payouts_of_advance_sales`](../../supabase/sql-functions/private/skip_payouts_of_advance_sales.sql) | 1 | `202611100153_store_advance` | — |
| [`private.store_advance_snapshot`](../../supabase/sql-functions/private/store_advance_snapshot.sql) | 1 | `202611270457_advance_second_approval_batch` | — |
| [`private.store_payout_identity_verified`](../../supabase/sql-functions/private/store_payout_identity_verified.sql) | 1 | `202611260390_store_onboarding_payout_gate` | — |
| [`private.store_payout_receipts`](../../supabase/sql-functions/private/store_payout_receipts.sql) | 1 | `202611260406_asaas_payout_receipts` | — |
| [`private.store_payout_sendable`](../../supabase/sql-functions/private/store_payout_sendable.sql) | 1 | `202611280504_advance_payout_schedule` | — |
| [`private.store_payout_statement_rows`](../../supabase/sql-functions/private/store_payout_statement_rows.sql) | 2 | `202611280504_advance_payout_schedule` | — |
| [`private.store_payout_verification_required`](../../supabase/sql-functions/private/store_payout_verification_required.sql) | 1 | `202611260390_store_onboarding_payout_gate` | `app/loja/solicitacoes/[id]/venda/page.tsx` |
| [`private.stuck_payout_snapshot`](../../supabase/sql-functions/private/stuck_payout_snapshot.sql) | 1 | `202611260296_stuck_asaas_payout_recovery` | — |
| [`private.sync_branch_payout_destination`](../../supabase/sql-functions/private/sync_branch_payout_destination.sql) | 1 | `202611170201_branch_store_commerce_invites` | — |
| [`private.transfer_stock_move`](../../supabase/sql-functions/private/transfer_stock_move.sql) | 1 | `202611280513_network_stock_transfers` | — |
| [`public.approve_store_advance`](../../supabase/sql-functions/public/approve_store_advance.sql) | 5 | `202611270457_advance_second_approval_batch` | `app/actions/payments.ts` |
| [`public.approve_store_advance_batch`](../../supabase/sql-functions/public/approve_store_advance_batch.sql) | 1 | `202611270457_advance_second_approval_batch` | `app/actions/advance-batch.ts` |
| [`public.attach_recovered_asaas_transfer`](../../supabase/sql-functions/public/attach_recovered_asaas_transfer.sql) | 1 | `202611090128_asaas_billing` | `lib/bank/asaas-webhook.ts` |
| [`public.claim_automatic_store_advances`](../../supabase/sql-functions/public/claim_automatic_store_advances.sql) | 1 | `202611280505_auto_approve_store_advances` | `app/api/cron/repasses/route.ts` |
| [`public.claim_payout_notices`](../../supabase/sql-functions/public/claim_payout_notices.sql) | 1 | `202611040094_ux_payments` | `lib/push/send.ts` |
| [`public.claim_store_payout_batches`](../../supabase/sql-functions/public/claim_store_payout_batches.sql) | 4 | `202611280504_advance_payout_schedule` | `app/api/cron/repasses/route.ts` |
| [`public.claim_store_payouts`](../../supabase/sql-functions/public/claim_store_payouts.sql) | 6 | `202611280504_advance_payout_schedule` | `app/api/cron/repasses/route.ts` |
| [`public.create_stock_transfer`](../../supabase/sql-functions/public/create_stock_transfer.sql) | 1 | `202611280513_network_stock_transfers` | `app/actions/network-stock.ts` |
| [`public.customer_network_transfers`](../../supabase/sql-functions/public/customer_network_transfers.sql) | 1 | `202611260414_network_customer_transfer` | — |
| [`public.finish_stock_transfer`](../../supabase/sql-functions/public/finish_stock_transfer.sql) | 1 | `202611280513_network_stock_transfers` | `app/actions/network-stock.ts` |
| [`public.finish_store_customer_transfer`](../../supabase/sql-functions/public/finish_store_customer_transfer.sql) | 1 | `202611260414_network_customer_transfer` | `app/actions/customer-network-transfer.ts` |
| [`public.finish_store_payout`](../../supabase/sql-functions/public/finish_store_payout.sql) | 2 | `202610310015_audit_fixes` | `app/api/cron/repasses/route.ts` |
| [`public.finish_store_payout_batch`](../../supabase/sql-functions/public/finish_store_payout_batch.sql) | 1 | `202611040094_ux_payments` | `app/api/cron/repasses/route.ts` |
| [`public.inspect_stuck_asaas_payout`](../../supabase/sql-functions/public/inspect_stuck_asaas_payout.sql) | 2 | `202611260320_reconciliation_step_up` | `app/actions/reconciliation-resolution.ts` |
| [`public.matrix_branch_payout_preview`](../../supabase/sql-functions/public/matrix_branch_payout_preview.sql) | 1 | `202611260412_matrix_branch_requests` | `app/operador/lojas/cadastros/[id]/page.tsx`, `app/unidades/nova/page.tsx` |
| [`public.open_payout_dispute`](../../supabase/sql-functions/public/open_payout_dispute.sql) | 1 | `202611260405_payout_disputes` | `app/actions/operations.ts` |
| [`public.operator_advance_queue`](../../supabase/sql-functions/public/operator_advance_queue.sql) | 1 | `202611130187_operator_advance_queue` | `lib/operator/payouts.ts` |
| [`public.operator_payout_page`](../../supabase/sql-functions/public/operator_payout_page.sql) | 2 | `202611260370_operator_export_permissions` | `lib/operator/payouts.ts` |
| [`public.payout_monthly`](../../supabase/sql-functions/public/payout_monthly.sql) | 1 | `202611040084_operator_wave` | — |
| [`public.payout_status_summary`](../../supabase/sql-functions/public/payout_status_summary.sql) | 1 | `202611040084_operator_wave` | `app/operador/financeiro/page.tsx`, `app/operador/repasses/page.tsx` |
| [`public.payout_summary`](../../supabase/sql-functions/public/payout_summary.sql) | 3 | `202611250275_store_staff_capabilities` | `app/loja/financeiro/page.tsx`, `lib/store/load-home.ts`, `lib/store/load-payout-dashboard.ts` |
| [`public.pending_advance_approvals`](../../supabase/sql-functions/public/pending_advance_approvals.sql) | 1 | `202611260335_dual_advance_approval` | — |
| [`public.reconcile_stuck_asaas_payout`](../../supabase/sql-functions/public/reconcile_stuck_asaas_payout.sql) | 1 | `202611260296_stuck_asaas_payout_recovery` | `app/actions/reconciliation-resolution.ts` |
| [`public.reconcile_stuck_asaas_payout_with_receipt`](../../supabase/sql-functions/public/reconcile_stuck_asaas_payout_with_receipt.sql) | 1 | `202611260406_asaas_payout_receipts` | `app/actions/reconciliation-resolution.ts` |
| [`public.record_payout_event`](../../supabase/sql-functions/public/record_payout_event.sql) | 3 | `202611040094_ux_payments` | `lib/bank/asaas-webhook.ts` |
| [`public.request_store_customer_transfer`](../../supabase/sql-functions/public/request_store_customer_transfer.sql) | 1 | `202611260414_network_customer_transfer` | `app/actions/customer-network-transfer.ts` |
| [`public.respond_customer_network_transfer`](../../supabase/sql-functions/public/respond_customer_network_transfer.sql) | 1 | `202611260414_network_customer_transfer` | — |
| [`public.retry_failed_payouts`](../../supabase/sql-functions/public/retry_failed_payouts.sql) | 1 | `202611010029_panel_improvements` | `app/actions/improvements.ts` |
| [`public.retry_store_payout`](../../supabase/sql-functions/public/retry_store_payout.sql) | 6 | `202611280505_auto_approve_store_advances` | `app/actions/payments.ts` |
| [`public.review_store_advance_batch`](../../supabase/sql-functions/public/review_store_advance_batch.sql) | 1 | `202611270457_advance_second_approval_batch` | `app/operador/repasses/page.tsx` |
| [`public.set_payout_auto_limit`](../../supabase/sql-functions/public/set_payout_auto_limit.sql) | 1 | `202611280505_auto_approve_store_advances` | `app/actions/ux-payments.ts` |
| [`public.set_payout_batching`](../../supabase/sql-functions/public/set_payout_batching.sql) | 1 | `202611040094_ux_payments` | `app/actions/ux-payments.ts` |
| [`public.set_store_payout_destination`](../../supabase/sql-functions/public/set_store_payout_destination.sql) | 5 | `202611260400_store_pix_change` | `app/actions/payments.ts`, `app/actions/store-signup.ts` |
| [`public.store_customer_transfer_options`](../../supabase/sql-functions/public/store_customer_transfer_options.sql) | 1 | `202611260414_network_customer_transfer` | `components/store/customer-network-transfer.tsx` |
| [`public.store_expected_payout`](../../supabase/sql-functions/public/store_expected_payout.sql) | 3 | `202611250275_store_staff_capabilities` | — |
| [`public.store_network_transfers`](../../supabase/sql-functions/public/store_network_transfers.sql) | 1 | `202611280513_network_stock_transfers` | `app/unidades/estoque/page.tsx` |
| [`public.store_payout_account`](../../supabase/sql-functions/public/store_payout_account.sql) | 1 | `202611250275_store_staff_capabilities` | `app/loja/repasses/conta/page.tsx`, `lib/operator/load-store.ts`, `lib/operator/payouts.ts` +2 |
| [`public.store_payout_by_customer`](../../supabase/sql-functions/public/store_payout_by_customer.sql) | 1 | `202611040081_store_wave` | — |
| [`public.store_payout_calendar`](../../supabase/sql-functions/public/store_payout_calendar.sql) | 2 | `202611280504_advance_payout_schedule` | `lib/store/load-payout-dashboard.ts` |
| [`public.store_payout_credit_page`](../../supabase/sql-functions/public/store_payout_credit_page.sql) | 1 | `202611280488_store_payout_calendar` | `lib/store/load-payout-dashboard.ts` |
| [`public.store_payout_page`](../../supabase/sql-functions/public/store_payout_page.sql) | 1 | `202611100149_payout_search_paging` | — |
| [`public.store_payout_receipt`](../../supabase/sql-functions/public/store_payout_receipt.sql) | 1 | `202611260406_asaas_payout_receipts` | `app/loja/repasses/[id]/comprovante/route.ts` |
| [`public.store_payout_receipt_ids`](../../supabase/sql-functions/public/store_payout_receipt_ids.sql) | 1 | `202611260406_asaas_payout_receipts` | `lib/store/load-payout-dashboard.ts` |
| [`public.store_payout_statement`](../../supabase/sql-functions/public/store_payout_statement.sql) | 1 | `202611260408_store_payout_statement` | `lib/queries/payouts.ts` |
| [`public.store_payout_statement_export`](../../supabase/sql-functions/public/store_payout_statement_export.sql) | 1 | `202611260408_store_payout_statement` | `lib/queries/payouts.ts` |
| [`public.store_payout_verification_required`](../../supabase/sql-functions/public/store_payout_verification_required.sql) | 1 | `202611260390_store_onboarding_payout_gate` | `app/loja/solicitacoes/[id]/venda/page.tsx` |
| [`public.transfer_application`](../../supabase/sql-functions/public/transfer_application.sql) | 2 | `202611280511_review_followups` | `app/actions/wave2.ts` |

## Cobrança, boletos e Pix

| Função | Versões | Última migration | Chamada pelo app |
|---|---:|---|---|
| [`private.agreement_cancellation_charge_ids`](../../supabase/sql-functions/private/agreement_cancellation_charge_ids.sql) | 1 | `202611270476_agreement_cancellation_asaas` | `lib/bank/agreement-boletos.ts` |
| [`private.agreement_installment_numbers`](../../supabase/sql-functions/private/agreement_installment_numbers.sql) | 1 | `202611260300_agreement_boleto_cancellation` | — |
| [`private.agreement_offer_quote`](../../supabase/sql-functions/private/agreement_offer_quote.sql) | 2 | `202611260322_sale_contract_late_rates` | — |
| [`private.agreement_payment_blocked`](../../supabase/sql-functions/private/agreement_payment_blocked.sql) | 1 | `202611260300_agreement_boleto_cancellation` | — |
| [`private.apply_bank_payment`](../../supabase/sql-functions/private/apply_bank_payment.sql) | 3 | `202611280484_store_fee_batch_reservation` | — |
| [`private.asaas_dispute_resolved`](../../supabase/sql-functions/private/asaas_dispute_resolved.sql) | 1 | `202611260341_asaas_refund_reconciliation` | — |
| [`private.asaas_refund_closing`](../../supabase/sql-functions/private/asaas_refund_closing.sql) | 1 | `202611260342_asaas_refund_monthly_closing` | — |
| [`private.automatic_collection_open`](../../supabase/sql-functions/private/automatic_collection_open.sql) | 2 | `202611260375_automatic_collection_calendar` | — |
| [`private.block_installment_creation_during_agreement`](../../supabase/sql-functions/private/block_installment_creation_during_agreement.sql) | 1 | `202611260300_agreement_boleto_cancellation` | — |
| [`private.block_sale_cancellation_with_active_asaas_charges`](../../supabase/sql-functions/private/block_sale_cancellation_with_active_asaas_charges.sql) | 1 | `202611220241_sale_cancellation_asaas_guard` | — |
| [`private.cancel_agreement_core`](../../supabase/sql-functions/private/cancel_agreement_core.sql) | — | — | — |
| [`private.cancel_agreement_installment_reminders`](../../supabase/sql-functions/private/cancel_agreement_installment_reminders.sql) | 1 | `202611010023_agreement_reminders` | — |
| [`private.cancel_agreements_with_sale`](../../supabase/sql-functions/private/cancel_agreements_with_sale.sql) | 1 | `202611010022_agreements` | — |
| [`private.cancel_installment_base`](../../supabase/sql-functions/private/cancel_installment_base.sql) | — | — | — |
| [`private.capture_store_webhook`](../../supabase/sql-functions/private/capture_store_webhook.sql) | 2 | `202611300526_store_webhook_overdue_boleto` | — |
| [`private.charge_target_sale`](../../supabase/sql-functions/private/charge_target_sale.sql) | 1 | `202611250273_company_charge_payer` | — |
| [`private.check_agreement_discount`](../../supabase/sql-functions/private/check_agreement_discount.sql) | 1 | `202611020054_wave8_compliance_controls` | — |
| [`private.collection_effective_due_on`](../../supabase/sql-functions/private/collection_effective_due_on.sql) | 1 | `202611260297_collection_business_days` | — |
| [`private.company_payment_allowed`](../../supabase/sql-functions/private/company_payment_allowed.sql) | 1 | `202611250273_company_charge_payer` | — |
| [`private.contract_late_rates`](../../supabase/sql-functions/private/contract_late_rates.sql) | 1 | `202611260322_sale_contract_late_rates` | — |
| [`private.customer_agreement_pix_target_before_manual_boleto`](../../supabase/sql-functions/private/customer_agreement_pix_target_before_manual_boleto.sql) | — | — | — |
| [`private.customer_agreement_pix_target_before_proof_reconciliation`](../../supabase/sql-functions/private/customer_agreement_pix_target_before_proof_reconciliation.sql) | 1 | `202611260322_sale_contract_late_rates` | — |
| [`private.customer_installment_pix_target_before_proof_reconciliation`](../../supabase/sql-functions/private/customer_installment_pix_target_before_proof_reconciliation.sql) | 1 | `202611260322_sale_contract_late_rates` | — |
| [`private.customer_overview_before_contract_payment_gate`](../../supabase/sql-functions/private/customer_overview_before_contract_payment_gate.sql) | — | — | — |
| [`private.customer_overview_before_payment_proof_reconciliation`](../../supabase/sql-functions/private/customer_overview_before_payment_proof_reconciliation.sql) | 2 | `202611280507_customer_payment_breakdown` | — |
| [`private.customer_payment_proof_pending`](../../supabase/sql-functions/private/customer_payment_proof_pending.sql) | 1 | `202611220238_customer_payment_proof_partial_reconciliation` | — |
| [`private.customer_sale_payoff_before_proof_reconciliation`](../../supabase/sql-functions/private/customer_sale_payoff_before_proof_reconciliation.sql) | — | — | — |
| [`private.enforce_installment_limit`](../../supabase/sql-functions/private/enforce_installment_limit.sql) | 1 | `202611040070_installment_limits` | — |
| [`private.enqueue_store_webhook`](../../supabase/sql-functions/private/enqueue_store_webhook.sql) | 1 | `202611270460_store_webhook_outbox` | — |
| [`private.guard_active_sale_asaas_operation`](../../supabase/sql-functions/private/guard_active_sale_asaas_operation.sql) | 3 | `202611270476_agreement_cancellation_asaas` | — |
| [`private.guard_company_asaas_claim`](../../supabase/sql-functions/private/guard_company_asaas_claim.sql) | 1 | `202611250273_company_charge_payer` | — |
| [`private.guard_company_boleto_attachment`](../../supabase/sql-functions/private/guard_company_boleto_attachment.sql) | 1 | `202611250273_company_charge_payer` | — |
| [`private.guard_customer_payment_creation_contract`](../../supabase/sql-functions/private/guard_customer_payment_creation_contract.sql) | 1 | `202611220243_installment_contract_consent_payments` | — |
| [`private.guard_customer_payment_proof`](../../supabase/sql-functions/private/guard_customer_payment_proof.sql) | 3 | `202611210225_customer_payment_proof_cancellation` | — |
| [`private.guard_new_customer_charge_during_proof`](../../supabase/sql-functions/private/guard_new_customer_charge_during_proof.sql) | 2 | `202611210225_customer_payment_proof_cancellation` | — |
| [`private.guard_payment_creation_during_proof`](../../supabase/sql-functions/private/guard_payment_creation_during_proof.sql) | 2 | `202611210225_customer_payment_proof_cancellation` | — |
| [`private.guard_sale_contract_asaas_operation`](../../supabase/sql-functions/private/guard_sale_contract_asaas_operation.sql) | 1 | `202611220243_installment_contract_consent_payments` | — |
| [`private.guard_store_fee_batch_asaas_claim`](../../supabase/sql-functions/private/guard_store_fee_batch_asaas_claim.sql) | 1 | `202611280484_store_fee_batch_reservation` | — |
| [`private.immutable_bank_charge`](../../supabase/sql-functions/private/immutable_bank_charge.sql) | 1 | `202611060123_payment_completion` | — |
| [`private.installment_blocks_consolidated_payment`](../../supabase/sql-functions/private/installment_blocks_consolidated_payment.sql) | 1 | `202611260294_consolidated_pix_replaces_asaas_boletos` | — |
| [`private.installment_bundle_eligible`](../../supabase/sql-functions/private/installment_bundle_eligible.sql) | 2 | `202611260294_consolidated_pix_replaces_asaas_boletos` | — |
| [`private.installment_cancellation_charge_ids`](../../supabase/sql-functions/private/installment_cancellation_charge_ids.sql) | 2 | `202611260402_automatic_installment_cancellation` | — |
| [`private.installment_principal_range`](../../supabase/sql-functions/private/installment_principal_range.sql) | 2 | `202611260340_asaas_installment_refunds` | — |
| [`private.installment_tracked_boleto`](../../supabase/sql-functions/private/installment_tracked_boleto.sql) | 1 | `202611260294_consolidated_pix_replaces_asaas_boletos` | — |
| [`private.issue_payment_link`](../../supabase/sql-functions/private/issue_payment_link.sql) | 2 | `202611220243_installment_contract_consent_payments` | — |
| [`private.late_charges_cents`](../../supabase/sql-functions/private/late_charges_cents.sql) | 3 | `202611260322_sale_contract_late_rates` | — |
| [`private.link_automatic_pix_installment`](../../supabase/sql-functions/private/link_automatic_pix_installment.sql) | 1 | `202611260385_link_automatic_pix_installment` | — |
| [`private.lock_agreement_cancellation`](../../supabase/sql-functions/private/lock_agreement_cancellation.sql) | 1 | `202611270476_agreement_cancellation_asaas` | — |
| [`private.manual_payment_snapshot`](../../supabase/sql-functions/private/manual_payment_snapshot.sql) | 1 | `202611260343_dual_manual_payment_writeoff` | — |
| [`private.mark_agreement_installment_paid_before_dual`](../../supabase/sql-functions/private/mark_agreement_installment_paid_before_dual.sql) | — | — | — |
| [`private.mark_installment_paid_before_dual`](../../supabase/sql-functions/private/mark_installment_paid_before_dual.sql) | — | — | — |
| [`private.monthly_closing_before_asaas_refunds`](../../supabase/sql-functions/private/monthly_closing_before_asaas_refunds.sql) | — | — | — |
| [`private.monthly_closing_by_store_before_asaas_refunds`](../../supabase/sql-functions/private/monthly_closing_by_store_before_asaas_refunds.sql) | — | — | — |
| [`private.needs_automatic_entry_charge`](../../supabase/sql-functions/private/needs_automatic_entry_charge.sql) | 1 | `202611250267_entry_and_webhook_reconciliation` | — |
| [`private.network_fee_pix_enabled`](../../supabase/sql-functions/private/network_fee_pix_enabled.sql) | 1 | `202611280484_store_fee_batch_reservation` | — |
| [`private.notify_agreement`](../../supabase/sql-functions/private/notify_agreement.sql) | 1 | `202611010024_notification_center` | — |
| [`private.notify_payment_review`](../../supabase/sql-functions/private/notify_payment_review.sql) | 1 | `202611010024_notification_center` | — |
| [`private.pay_link_agreement_pix_target_before_manual_boleto`](../../supabase/sql-functions/private/pay_link_agreement_pix_target_before_manual_boleto.sql) | — | — | — |
| [`private.pay_link_agreement_pix_target_before_proof_reconciliation`](../../supabase/sql-functions/private/pay_link_agreement_pix_target_before_proof_reconciliation.sql) | 1 | `202611260322_sale_contract_late_rates` | — |
| [`private.pay_link_installment_pix_target_before_proof_reconciliation`](../../supabase/sql-functions/private/pay_link_installment_pix_target_before_proof_reconciliation.sql) | 1 | `202611260322_sale_contract_late_rates` | — |
| [`private.payment_link_sale`](../../supabase/sql-functions/private/payment_link_sale.sql) | 2 | `202611220243_installment_contract_consent_payments` | — |
| [`private.portal_agreement_pix_target_before_manual_boleto`](../../supabase/sql-functions/private/portal_agreement_pix_target_before_manual_boleto.sql) | — | — | — |
| [`private.portal_agreement_pix_target_before_proof_reconciliation`](../../supabase/sql-functions/private/portal_agreement_pix_target_before_proof_reconciliation.sql) | 1 | `202611260322_sale_contract_late_rates` | — |
| [`private.portal_installment_pix_target_before_proof_reconciliation`](../../supabase/sql-functions/private/portal_installment_pix_target_before_proof_reconciliation.sql) | 1 | `202611260322_sale_contract_late_rates` | — |
| [`private.portal_view_before_contract_payment_gate`](../../supabase/sql-functions/private/portal_view_before_contract_payment_gate.sql) | — | — | — |
| [`private.queue_payment_receipt`](../../supabase/sql-functions/private/queue_payment_receipt.sql) | 1 | `202611010033_requested_docs_receipts_upload_verify` | — |
| [`private.reconciliation_items_before_asaas_refunds`](../../supabase/sql-functions/private/reconciliation_items_before_asaas_refunds.sql) | 1 | `202611280484_store_fee_batch_reservation` | — |
| [`private.record_customer_payoff_paid_product_event`](../../supabase/sql-functions/private/record_customer_payoff_paid_product_event.sql) | 2 | `202611270468_customer_payoff_metric_isolation` | — |
| [`private.record_data_export_before_batch_billing`](../../supabase/sql-functions/private/record_data_export_before_batch_billing.sql) | — | — | — |
| [`private.record_manual_payment`](../../supabase/sql-functions/private/record_manual_payment.sql) | 1 | `202611260343_dual_manual_payment_writeoff` | — |
| [`private.remember_bank_charge`](../../supabase/sql-functions/private/remember_bank_charge.sql) | 1 | `202611060123_payment_completion` | — |
| [`private.remember_store_fee_batch_charge`](../../supabase/sql-functions/private/remember_store_fee_batch_charge.sql) | 1 | `202611280484_store_fee_batch_reservation` | — |
| [`private.require_asaas_dispute_outcome`](../../supabase/sql-functions/private/require_asaas_dispute_outcome.sql) | 1 | `202611260341_asaas_refund_reconciliation` | — |
| [`private.require_store_webhook_admin`](../../supabase/sql-functions/private/require_store_webhook_admin.sql) | 1 | `202611270460_store_webhook_outbox` | — |
| [`private.reserve_entry_payment_core`](../../supabase/sql-functions/private/reserve_entry_payment_core.sql) | — | — | — |
| [`private.reserve_installment_cancellation_base`](../../supabase/sql-functions/private/reserve_installment_cancellation_base.sql) | — | — | — |
| [`private.reserve_manual_payment_writeoff_before_manual_boleto_guard`](../../supabase/sql-functions/private/reserve_manual_payment_writeoff_before_manual_boleto_guard.sql) | 1 | `202611260322_sale_contract_late_rates` | — |
| [`private.reserve_manual_payment_writeoff_unchecked`](../../supabase/sql-functions/private/reserve_manual_payment_writeoff_unchecked.sql) | 1 | `202611220236_manual_installment_boleto_writeoff_guard` | — |
| [`private.reserved_installment_boleto_ids`](../../supabase/sql-functions/private/reserved_installment_boleto_ids.sql) | 1 | `202611260294_consolidated_pix_replaces_asaas_boletos` | — |
| [`private.sale_contract_payment_allowed`](../../supabase/sql-functions/private/sale_contract_payment_allowed.sql) | 1 | `202611220243_installment_contract_consent_payments` | — |
| [`private.sale_payoff_items`](../../supabase/sql-functions/private/sale_payoff_items.sql) | 3 | `202611260341_asaas_refund_reconciliation` | — |
| [`private.schedule_agreement_due_reminders`](../../supabase/sql-functions/private/schedule_agreement_due_reminders.sql) | 1 | `202611010023_agreement_reminders` | — |
| [`private.set_agreement_max_discount`](../../supabase/sql-functions/private/set_agreement_max_discount.sql) | — | — | `app/actions/compliance.ts` |
| [`private.set_collection_policy`](../../supabase/sql-functions/private/set_collection_policy.sql) | — | — | `app/actions/fees.ts` |
| [`private.set_default_payment_rates`](../../supabase/sql-functions/private/set_default_payment_rates.sql) | — | — | `app/actions/stores.ts` |
| [`private.set_store_billing_start`](../../supabase/sql-functions/private/set_store_billing_start.sql) | 1 | `202610310015_audit_fixes` | — |
| [`private.settle_agreement_installment_pix`](../../supabase/sql-functions/private/settle_agreement_installment_pix.sql) | 2 | `202611060123_payment_completion` | — |
| [`private.settle_installment`](../../supabase/sql-functions/private/settle_installment.sql) | 3 | `202611040071_reverse_manual_payment` | — |
| [`private.settle_installment_bundle`](../../supabase/sql-functions/private/settle_installment_bundle.sql) | 1 | `202611040094_ux_payments` | — |
| [`private.settle_sale_payoff`](../../supabase/sql-functions/private/settle_sale_payoff.sql) | 1 | `202611040075_early_payoff` | — |
| [`private.snapshot_contract_late_rates`](../../supabase/sql-functions/private/snapshot_contract_late_rates.sql) | 1 | `202611260322_sale_contract_late_rates` | — |
| [`private.store_max_installments`](../../supabase/sql-functions/private/store_max_installments.sql) | 1 | `202611040070_installment_limits` | — |
| [`private.store_pix_change_hold_until`](../../supabase/sql-functions/private/store_pix_change_hold_until.sql) | 1 | `202611260400_store_pix_change` | — |
| [`private.store_pix_change_snapshot`](../../supabase/sql-functions/private/store_pix_change_snapshot.sql) | 1 | `202611260400_store_pix_change` | — |
| [`private.store_pix_change_status`](../../supabase/sql-functions/private/store_pix_change_status.sql) | 1 | `202611260400_store_pix_change` | `app/loja/repasses/conta/page.tsx` |
| [`private.store_pix_holder_document`](../../supabase/sql-functions/private/store_pix_holder_document.sql) | 1 | `202611260400_store_pix_change` | — |
| [`private.store_pix_protected_terms`](../../supabase/sql-functions/private/store_pix_protected_terms.sql) | 1 | `202611260400_store_pix_change` | — |
| [`private.track_bank_charge`](../../supabase/sql-functions/private/track_bank_charge.sql) | 1 | `202611060123_payment_completion` | — |
| [`public.activate_store_pix_change`](../../supabase/sql-functions/public/activate_store_pix_change.sql) | 1 | `202611260400_store_pix_change` | `app/actions/store-pix-change.ts` |
| [`public.agreement_cancellation_charge_ids`](../../supabase/sql-functions/public/agreement_cancellation_charge_ids.sql) | 1 | `202611270476_agreement_cancellation_asaas` | `lib/bank/agreement-boletos.ts` |
| [`public.agreement_installments_to_issue`](../../supabase/sql-functions/public/agreement_installments_to_issue.sql) | 3 | `202611270481_boleto_and_bureau_queue_depth` | `lib/bank/boleto-charge.ts` |
| [`public.approve_store_pix_change`](../../supabase/sql-functions/public/approve_store_pix_change.sql) | 1 | `202611260400_store_pix_change` | `app/actions/store-pix-change.ts` |
| [`public.asaas_refund_case`](../../supabase/sql-functions/public/asaas_refund_case.sql) | 1 | `202611260340_asaas_installment_refunds` | `app/actions/reconciliation-resolution.ts` |
| [`public.attach_agreement_installment_charge`](../../supabase/sql-functions/public/attach_agreement_installment_charge.sql) | 1 | `202611040087_customer_wave` | — |
| [`public.attach_asaas_boleto`](../../supabase/sql-functions/public/attach_asaas_boleto.sql) | 2 | `202611160205_payment_creation_claims` | — |
| [`public.attach_automatic_pix_fallback`](../../supabase/sql-functions/public/attach_automatic_pix_fallback.sql) | 1 | `202611260387_automatic_pix_fallback` | `lib/bank/pix-automatic-fallback.ts` |
| [`public.attach_customer_app_sale_payoff_charge`](../../supabase/sql-functions/public/attach_customer_app_sale_payoff_charge.sql) | 2 | `202611270468_customer_payoff_metric_isolation` | `lib/bank/payoff-charge.ts` |
| [`public.attach_entry_charge`](../../supabase/sql-functions/public/attach_entry_charge.sql) | 3 | `202611100154_entry_payment_methods` | — |
| [`public.attach_installment_bundle_charge`](../../supabase/sql-functions/public/attach_installment_bundle_charge.sql) | 3 | `202611260294_consolidated_pix_replaces_asaas_boletos` | — |
| [`public.attach_installment_charge`](../../supabase/sql-functions/public/attach_installment_charge.sql) | 2 | `202611160203_customer_payment_exclusivity` | — |
| [`public.attach_pix_automatic_entry_payment`](../../supabase/sql-functions/public/attach_pix_automatic_entry_payment.sql) | 1 | `202611100157_pix_automatic_entry` | `lib/bank/asaas-webhook.ts` |
| [`public.attach_reserved_asaas_boleto`](../../supabase/sql-functions/public/attach_reserved_asaas_boleto.sql) | 1 | `202611160205_payment_creation_claims` | — |
| [`public.attach_reserved_entry_charge`](../../supabase/sql-functions/public/attach_reserved_entry_charge.sql) | 1 | `202611210215_entry_pix_writeoff_serialization` | `lib/bank/entry-charge.ts` |
| [`public.attach_reserved_installment_bundle_charge`](../../supabase/sql-functions/public/attach_reserved_installment_bundle_charge.sql) | 1 | `202611160205_payment_creation_claims` | `lib/bank/bundle-charge.ts` |
| [`public.attach_reserved_installment_pix`](../../supabase/sql-functions/public/attach_reserved_installment_pix.sql) | 1 | `202611160205_payment_creation_claims` | — |
| [`public.attach_reserved_sale_payoff_charge`](../../supabase/sql-functions/public/attach_reserved_sale_payoff_charge.sql) | 1 | `202611160205_payment_creation_claims` | `lib/bank/payoff-charge.ts` |
| [`public.attach_sale_payoff_charge`](../../supabase/sql-functions/public/attach_sale_payoff_charge.sql) | 3 | `202611260294_consolidated_pix_replaces_asaas_boletos` | — |
| [`public.attach_store_credit_topup_charge`](../../supabase/sql-functions/public/attach_store_credit_topup_charge.sql) | 1 | `202611040068_credit_bureau` | `lib/bank/store-credit-charge.ts` |
| [`public.attach_store_fee_batch_pix`](../../supabase/sql-functions/public/attach_store_fee_batch_pix.sql) | 1 | `202611280484_store_fee_batch_reservation` | `lib/bank/store-fee-batch.ts` |
| [`public.attach_store_fee_charge`](../../supabase/sql-functions/public/attach_store_fee_charge.sql) | 2 | `202610310015_audit_fixes` | `lib/bank/store-fee-charge.ts` |
| [`public.automatic_entry_charges_to_issue`](../../supabase/sql-functions/public/automatic_entry_charges_to_issue.sql) | 1 | `202611250267_entry_and_webhook_reconciliation` | `lib/bank/entry-charge.ts` |
| [`public.begin_message_template_test`](../../supabase/sql-functions/public/begin_message_template_test.sql) | 1 | `202611120180_chat_attachments_and_tools` | `app/actions/message-test.ts` |
| [`public.billing_summary`](../../supabase/sql-functions/public/billing_summary.sql) | 2 | `202611250275_store_staff_capabilities` | `app/operador/cobrancas/lote/page.tsx`, `app/operador/cobrancas/page.tsx`, `app/operador/tv/page.tsx` |
| [`public.cancel_agreement`](../../supabase/sql-functions/public/cancel_agreement.sql) | 3 | `202611270476_agreement_cancellation_asaas` | `app/actions/agreements.ts` |
| [`public.cancel_installment`](../../supabase/sql-functions/public/cancel_installment.sql) | 4 | `202611260402_automatic_installment_cancellation` | `app/actions/cancellations.ts` |
| [`public.carnet_installments_to_issue`](../../supabase/sql-functions/public/carnet_installments_to_issue.sql) | 4 | `202611270481_boleto_and_bureau_queue_depth` | `lib/bank/boleto-charge.ts` |
| [`public.case_followup_renegotiation`](../../supabase/sql-functions/public/case_followup_renegotiation.sql) | 1 | `202611090132_case_followup` | `app/operador/renegociacoes/[id]/page.tsx` |
| [`public.change_collection_promise`](../../supabase/sql-functions/public/change_collection_promise.sql) | 1 | `202611060120_financial_management_actions` | — |
| [`public.charge_payer_context`](../../supabase/sql-functions/public/charge_payer_context.sql) | 2 | `202611280484_store_fee_batch_reservation` | `lib/bank/asaas.ts` |
| [`public.claim_asaas_operation`](../../supabase/sql-functions/public/claim_asaas_operation.sql) | 5 | `202611260294_consolidated_pix_replaces_asaas_boletos` | `lib/bank/asaas.ts`, `lib/bank/pix-automatic.ts` |
| [`public.claim_asaas_webhook_retry`](../../supabase/sql-functions/public/claim_asaas_webhook_retry.sql) | 2 | `202611260320_reconciliation_step_up` | `app/actions/reconciliation-resolution.ts` |
| [`public.claim_asaas_webhooks`](../../supabase/sql-functions/public/claim_asaas_webhooks.sql) | 1 | `202611260434_asaas_webhook_queue` | `app/api/cron/asaas-webhooks/route.ts` |
| [`public.claim_collection_send`](../../supabase/sql-functions/public/claim_collection_send.sql) | 2 | `202611260355_collection_contact_preferences` | `app/actions/collection-send.ts` |
| [`public.claim_initial_asaas_entry`](../../supabase/sql-functions/public/claim_initial_asaas_entry.sql) | 1 | `202611250267_entry_and_webhook_reconciliation` | `lib/bank/asaas.ts` |
| [`public.claim_payment_receipts`](../../supabase/sql-functions/public/claim_payment_receipts.sql) | 3 | `202611290520_payment_receipt_coupon` | `app/api/cron/notificacoes/route.ts` |
| [`public.claim_store_pix_change_notice`](../../supabase/sql-functions/public/claim_store_pix_change_notice.sql) | 1 | `202611260401_store_pix_change_notices` | `lib/bank/store-pix-change.ts` |
| [`public.claim_store_webhooks`](../../supabase/sql-functions/public/claim_store_webhooks.sql) | 1 | `202611270460_store_webhook_outbox` | `app/api/cron/webhooks-lojas/route.ts` |
| [`public.close_collection_promise`](../../supabase/sql-functions/public/close_collection_promise.sql) | 1 | `202611040064_operator_edit_undo` | `app/actions/operator-edits.ts` |
| [`public.collection_notice_identity`](../../supabase/sql-functions/public/collection_notice_identity.sql) | 1 | `202611260374_collection_notice_identity` | `lib/messages/collection-contact.ts` |
| [`public.collection_policy_calendar`](../../supabase/sql-functions/public/collection_policy_calendar.sql) | 1 | `202611260297_collection_business_days` | `app/actions/collection-send.ts`, `app/api/cron/notificacoes/route.ts`, `app/operador/cobranca-hoje/page.tsx` +7 |
| [`public.collection_queue_today`](../../supabase/sql-functions/public/collection_queue_today.sql) | 2 | `202611040094_ux_payments` | `app/actions/collection-send.ts`, `app/operador/cobranca-hoje/page.tsx` |
| [`public.collection_recovery`](../../supabase/sql-functions/public/collection_recovery.sql) | 1 | `202611010046_wave3_improvements` | `app/operador/indicadores/page.tsx` |
| [`public.complete_customer_payment_proof`](../../supabase/sql-functions/public/complete_customer_payment_proof.sql) | 1 | `202611210225_customer_payment_proof_cancellation` | `lib/bank/payment-proof.ts` |
| [`public.complete_installment_pix`](../../supabase/sql-functions/public/complete_installment_pix.sql) | 4 | `202611250269_public_payment_link_proof_pause` | `lib/bank/installment-charge.ts` |
| [`public.confirm_agreement_proposal`](../../supabase/sql-functions/public/confirm_agreement_proposal.sql) | 3 | `202611260300_agreement_boleto_cancellation` | `app/actions/wave2.ts` |
| [`public.confirm_store_pix_change_verification`](../../supabase/sql-functions/public/confirm_store_pix_change_verification.sql) | 1 | `202611260400_store_pix_change` | `lib/bank/store-pix-change.ts` |
| [`public.contest_store_pix_change`](../../supabase/sql-functions/public/contest_store_pix_change.sql) | 1 | `202611260400_store_pix_change` | `app/actions/store-pix-change.ts` |
| [`public.correct_open_boleto`](../../supabase/sql-functions/public/correct_open_boleto.sql) | 1 | `202611060120_financial_management_actions` | — |
| [`public.create_agreement`](../../supabase/sql-functions/public/create_agreement.sql) | 5 | `202611260322_sale_contract_late_rates` | `app/actions/agreements.ts` |
| [`public.create_agreement_proposal`](../../supabase/sql-functions/public/create_agreement_proposal.sql) | 3 | `202611260322_sale_contract_late_rates` | `app/actions/agreements.ts` |
| [`public.customer_agreement_offers`](../../supabase/sql-functions/public/customer_agreement_offers.sql) | 1 | `202611040094_ux_payments` | — |
| [`public.customer_agreement_pix_target`](../../supabase/sql-functions/public/customer_agreement_pix_target.sql) | 4 | `202611230260_installment_pix_manual_boleto_guard` | — |
| [`public.customer_agreement_proposals`](../../supabase/sql-functions/public/customer_agreement_proposals.sql) | 1 | `202611010044_wave2_improvements` | — |
| [`public.customer_answer_agreement_proposal`](../../supabase/sql-functions/public/customer_answer_agreement_proposal.sql) | 1 | `202611010044_wave2_improvements` | — |
| [`public.customer_boleto_pix`](../../supabase/sql-functions/public/customer_boleto_pix.sql) | 1 | `202611260420_customer_boleto_pix` | — |
| [`public.customer_installment_bundle`](../../supabase/sql-functions/public/customer_installment_bundle.sql) | 2 | `202611220243_installment_contract_consent_payments` | — |
| [`public.customer_installment_pix_target`](../../supabase/sql-functions/public/customer_installment_pix_target.sql) | 4 | `202611220243_installment_contract_consent_payments` | — |
| [`public.customer_payment_proof_snapshot`](../../supabase/sql-functions/public/customer_payment_proof_snapshot.sql) | 1 | `202611210225_customer_payment_proof_cancellation` | `lib/bank/payment-proof.ts` |
| [`public.customer_pix_automatic_status`](../../supabase/sql-functions/public/customer_pix_automatic_status.sql) | 1 | `202611270462_customer_pix_automatic_status` | — |
| [`public.customer_renegotiation`](../../supabase/sql-functions/public/customer_renegotiation.sql) | 3 | `202611280511_review_followups` | — |
| [`public.customer_request_agreement_offer`](../../supabase/sql-functions/public/customer_request_agreement_offer.sql) | 1 | `202611040094_ux_payments` | — |
| [`public.customer_sale_payoff`](../../supabase/sql-functions/public/customer_sale_payoff.sql) | 4 | `202611220243_installment_contract_consent_payments` | — |
| [`public.disable_store_webhook`](../../supabase/sql-functions/public/disable_store_webhook.sql) | 1 | `202611270460_store_webhook_outbox` | `app/loja/integracoes/actions.ts` |
| [`public.due_uncertain_asaas_charges`](../../supabase/sql-functions/public/due_uncertain_asaas_charges.sql) | 2 | `202611280484_store_fee_batch_reservation` | `lib/bank/asaas-charge-recovery.ts` |
| [`public.enqueue_asaas_webhook`](../../supabase/sql-functions/public/enqueue_asaas_webhook.sql) | 1 | `202611260434_asaas_webhook_queue` | `app/api/webhooks/asaas/route.ts` |
| [`public.enqueue_overdue_store_webhooks`](../../supabase/sql-functions/public/enqueue_overdue_store_webhooks.sql) | 1 | `202611300526_store_webhook_overdue_boleto` | `app/api/cron/webhooks-lojas/route.ts` |
| [`public.finish_asaas_webhook`](../../supabase/sql-functions/public/finish_asaas_webhook.sql) | 1 | `202611260434_asaas_webhook_queue` | `app/api/cron/asaas-webhooks/route.ts` |
| [`public.finish_asaas_webhook_retry`](../../supabase/sql-functions/public/finish_asaas_webhook_retry.sql) | 1 | `202611260303_asaas_webhook_anomaly_reprocessing` | `app/actions/reconciliation-resolution.ts` |
| [`public.finish_payment_receipt`](../../supabase/sql-functions/public/finish_payment_receipt.sql) | 1 | `202611010033_requested_docs_receipts_upload_verify` | `app/api/cron/notificacoes/route.ts` |
| [`public.finish_store_pix_change_notice`](../../supabase/sql-functions/public/finish_store_pix_change_notice.sql) | 1 | `202611260401_store_pix_change_notices` | `lib/bank/store-pix-change.ts` |
| [`public.finish_store_webhook`](../../supabase/sql-functions/public/finish_store_webhook.sql) | 1 | `202611270460_store_webhook_outbox` | `app/api/cron/webhooks-lojas/route.ts` |
| [`public.flag_payment_review`](../../supabase/sql-functions/public/flag_payment_review.sql) | 2 | `202611250267_entry_and_webhook_reconciliation` | `lib/bank/asaas-webhook.ts` |
| [`public.flag_unattached_asaas_payment`](../../supabase/sql-functions/public/flag_unattached_asaas_payment.sql) | 1 | `202611100152_asaas_unattached_review` | `lib/bank/asaas-webhook.ts` |
| [`public.inspect_reconciliation_payment`](../../supabase/sql-functions/public/inspect_reconciliation_payment.sql) | 2 | `202611090128_asaas_billing` | `app/actions/reconciliation-resolution.ts` |
| [`public.inspect_uncertain_asaas_charge`](../../supabase/sql-functions/public/inspect_uncertain_asaas_charge.sql) | 1 | `202611260295_uncertain_asaas_charge_recovery` | `app/actions/reconciliation-resolution.ts` |
| [`public.install_store_webhook`](../../supabase/sql-functions/public/install_store_webhook.sql) | 1 | `202611270460_store_webhook_outbox` | `app/loja/integracoes/actions.ts` |
| [`public.invalidate_manual_payment_pix`](../../supabase/sql-functions/public/invalidate_manual_payment_pix.sql) | 5 | `202611260321_manual_writeoff_step_up` | `lib/bank/manual-writeoff.ts` |
| [`public.issue_collection_payment_link`](../../supabase/sql-functions/public/issue_collection_payment_link.sql) | 1 | `202611280506_collection_live_payment_links` | `app/actions/collection-send.ts` |
| [`public.list_store_webhook_deliveries`](../../supabase/sql-functions/public/list_store_webhook_deliveries.sql) | 1 | `202611270460_store_webhook_outbox` | `app/loja/integracoes/page.tsx` |
| [`public.list_store_webhooks`](../../supabase/sql-functions/public/list_store_webhooks.sql) | 1 | `202611270460_store_webhook_outbox` | `app/loja/integracoes/page.tsx` |
| [`public.manual_payment_approval`](../../supabase/sql-functions/public/manual_payment_approval.sql) | 1 | `202611260343_dual_manual_payment_writeoff` | `app/actions/payments.ts` |
| [`public.mark_agreement_installment_paid`](../../supabase/sql-functions/public/mark_agreement_installment_paid.sql) | 9 | `202612220555_agreement_payment_method` | `app/actions/agreements.ts`, `app/actions/payments.ts` |
| [`public.mark_external_provider_payment`](../../supabase/sql-functions/public/mark_external_provider_payment.sql) | 1 | `202611300531_external_provider_payments` | `lib/bank/asaas-webhook.ts` |
| [`public.mark_installment_paid`](../../supabase/sql-functions/public/mark_installment_paid.sql) | 9 | `202611260343_dual_manual_payment_writeoff` | `app/actions/operator-tools.ts`, `app/actions/payments.ts` |
| [`public.my_max_installments`](../../supabase/sql-functions/public/my_max_installments.sql) | 1 | `202611040070_installment_limits` | `app/loja/etiquetas/page.tsx`, `app/loja/orcamentos/page.tsx`, `app/loja/produtos/[id]/page.tsx` +3 |
| [`public.notify_expired_entry_pix`](../../supabase/sql-functions/public/notify_expired_entry_pix.sql) | 1 | `202611260302_entry_pix_expiry_notifications` | `app/api/cron/notificacoes/route.ts` |
| [`public.operator_billing_agenda`](../../supabase/sql-functions/public/operator_billing_agenda.sql) | 1 | `202611270482_billing_agenda_and_reminder_totals` | — |
| [`public.operator_billing_installment_page`](../../supabase/sql-functions/public/operator_billing_installment_page.sql) | 4 | `202612200551_receivables_period` | `app/operador/cobrancas/page.tsx`, `app/operador/financeiro/recebimentos/exportar/route.ts`, `app/operador/financeiro/recebimentos/page.tsx` |
| [`public.operator_billing_reminder_page`](../../supabase/sql-functions/public/operator_billing_reminder_page.sql) | 1 | `202611280483_operator_billing_pages` | `app/operador/cobrancas/lembretes/page.tsx` |
| [`public.operator_billing_reminder_totals`](../../supabase/sql-functions/public/operator_billing_reminder_totals.sql) | 1 | `202611270482_billing_agenda_and_reminder_totals` | — |
| [`public.operator_charge_timeline`](../../supabase/sql-functions/public/operator_charge_timeline.sql) | 1 | `202611280508_store_operational_payment_records` | — |
| [`public.operator_collection_productivity`](../../supabase/sql-functions/public/operator_collection_productivity.sql) | 2 | `202611260465_scoped_operator_evidence_reporting` | `app/operador/equipe/cobranca/page.tsx` |
| [`public.operator_function_collection`](../../supabase/sql-functions/public/operator_function_collection.sql) | 1 | `202611260464_scoped_operator_workspaces` | `app/operador/funcoes/page.tsx` |
| [`public.operator_overdue_workbench`](../../supabase/sql-functions/public/operator_overdue_workbench.sql) | 1 | `202611260286_operator_scale` | `app/operador/vencidas/page.tsx` |
| [`public.operator_receivables_summary`](../../supabase/sql-functions/public/operator_receivables_summary.sql) | 1 | `202612200551_receivables_period` | `app/operador/financeiro/page.tsx`, `app/operador/financeiro/recebimentos/page.tsx` |
| [`public.overdue_buckets`](../../supabase/sql-functions/public/overdue_buckets.sql) | 1 | `202611040084_operator_wave` | — |
| [`public.pay_link_agreement_pix_target`](../../supabase/sql-functions/public/pay_link_agreement_pix_target.sql) | 3 | `202611230260_installment_pix_manual_boleto_guard` | — |
| [`public.pay_link_installment_pix_target`](../../supabase/sql-functions/public/pay_link_installment_pix_target.sql) | 2 | `202611220238_customer_payment_proof_partial_reconciliation` | — |
| [`public.payment_receipt_view`](../../supabase/sql-functions/public/payment_receipt_view.sql) | 1 | `202611290520_payment_receipt_coupon` | — |
| [`public.pending_asaas_refund_approvals`](../../supabase/sql-functions/public/pending_asaas_refund_approvals.sql) | 1 | `202611260340_asaas_installment_refunds` | — |
| [`public.pending_store_pix_changes`](../../supabase/sql-functions/public/pending_store_pix_changes.sql) | 1 | `202611260400_store_pix_change` | `app/operador/financeiro/contas-pix/page.tsx` |
| [`public.portal_agreement_pix_target`](../../supabase/sql-functions/public/portal_agreement_pix_target.sql) | 6 | `202611230260_installment_pix_manual_boleto_guard` | — |
| [`public.portal_installment_pix_target`](../../supabase/sql-functions/public/portal_installment_pix_target.sql) | 3 | `202611220243_installment_contract_consent_payments` | — |
| [`public.process_evolution_collection_reply`](../../supabase/sql-functions/public/process_evolution_collection_reply.sql) | 1 | `202611260376_evolution_collection_replies` | `app/api/webhooks/evolution/route.ts` |
| [`public.purge_expired_evolution_collection_links`](../../supabase/sql-functions/public/purge_expired_evolution_collection_links.sql) | 1 | `202611260376_evolution_collection_replies` | — |
| [`public.read_store_pix_change_verification`](../../supabase/sql-functions/public/read_store_pix_change_verification.sql) | 1 | `202611260400_store_pix_change` | `lib/bank/store-pix-change.ts` |
| [`public.receivables_aging`](../../supabase/sql-functions/public/receivables_aging.sql) | 3 | `202611250275_store_staff_capabilities` | `app/operador/relatorios/exportar/route.ts` |
| [`public.reconcile_cancelled_agreement_charge`](../../supabase/sql-functions/public/reconcile_cancelled_agreement_charge.sql) | 1 | `202611270476_agreement_cancellation_asaas` | `lib/bank/agreement-boletos.ts` |
| [`public.reconcile_customer_payment_proof_cancellations`](../../supabase/sql-functions/public/reconcile_customer_payment_proof_cancellations.sql) | 1 | `202611220238_customer_payment_proof_partial_reconciliation` | `lib/bank/payment-proof.ts` |
| [`public.reconcile_manual_payment_writeoff_cancellations`](../../supabase/sql-functions/public/reconcile_manual_payment_writeoff_cancellations.sql) | 1 | `202611230259_manual_writeoff_environment_reconciliation` | `lib/bank/manual-writeoff.ts` |
| [`public.reconcile_reserved_installment_boleto`](../../supabase/sql-functions/public/reconcile_reserved_installment_boleto.sql) | 2 | `202611260300_agreement_boleto_cancellation` | `lib/bank/reserved-boletos.ts` |
| [`public.reconcile_uncertain_asaas_charge`](../../supabase/sql-functions/public/reconcile_uncertain_asaas_charge.sql) | 1 | `202611260295_uncertain_asaas_charge_recovery` | `lib/bank/asaas-charge-recovery.ts` |
| [`public.record_asaas_payment_review`](../../supabase/sql-functions/public/record_asaas_payment_review.sql) | 3 | `202611260340_asaas_installment_refunds` | `app/actions/reconciliation-resolution.ts`, `lib/bank/asaas-webhook.ts` |
| [`public.record_automatic_entry_charge`](../../supabase/sql-functions/public/record_automatic_entry_charge.sql) | 1 | `202611250267_entry_and_webhook_reconciliation` | `lib/bank/entry-charge.ts` |
| [`public.record_collection_contact`](../../supabase/sql-functions/public/record_collection_contact.sql) | 2 | `202611260464_scoped_operator_workspaces` | `app/actions/collection-send.ts`, `app/actions/operations.ts`, `app/operador/funcoes/actions.ts` |
| [`public.record_evolution_collection_link`](../../supabase/sql-functions/public/record_evolution_collection_link.sql) | 1 | `202611260376_evolution_collection_replies` | `app/api/cron/notificacoes/route.ts` |
| [`public.record_provider_payment`](../../supabase/sql-functions/public/record_provider_payment.sql) | 12 | `202611220255_same_asaas_charge_event_lifecycle` | `lib/bank/asaas-webhook.ts` |
| [`public.register_agreement_boleto`](../../supabase/sql-functions/public/register_agreement_boleto.sql) | 3 | `202611060120_financial_management_actions` | `app/actions/agreements.ts` |
| [`public.register_installment_boleto`](../../supabase/sql-functions/public/register_installment_boleto.sql) | 6 | `202611160205_payment_creation_claims` | `app/actions/applications.ts`, `app/actions/operator-tools.ts` |
| [`public.register_store_fee_boleto`](../../supabase/sql-functions/public/register_store_fee_boleto.sql) | 3 | `202611060120_financial_management_actions` | `app/actions/fees.ts` |
| [`public.release_collection_send`](../../supabase/sql-functions/public/release_collection_send.sql) | 1 | `202611050116_collection_send_claims` | `app/actions/collection-send.ts` |
| [`public.release_entry_charge`](../../supabase/sql-functions/public/release_entry_charge.sql) | 1 | `202611100154_entry_payment_methods` | `lib/bank/entry-charge.ts`, `lib/bank/pix-automatic.ts` |
| [`public.release_sale_payment_creation`](../../supabase/sql-functions/public/release_sale_payment_creation.sql) | 1 | `202611160205_payment_creation_claims` | `lib/bank/agreement-boletos.ts`, `lib/bank/boleto-charge.ts`, `lib/bank/bundle-charge.ts` +6 |
| [`public.remember_asaas_charge`](../../supabase/sql-functions/public/remember_asaas_charge.sql) | 2 | `202611280484_store_fee_batch_reservation` | `lib/bank/asaas-webhook.ts`, `lib/bank/asaas.ts` |
| [`public.reopen_asaas_refunded_installment`](../../supabase/sql-functions/public/reopen_asaas_refunded_installment.sql) | 1 | `202611260340_asaas_installment_refunds` | `app/actions/reconciliation-resolution.ts` |
| [`public.reprocess_reconciliation_payment`](../../supabase/sql-functions/public/reprocess_reconciliation_payment.sql) | 4 | `202611260320_reconciliation_step_up` | `app/actions/reconciliation-resolution.ts` |
| [`public.request_store_pix_change`](../../supabase/sql-functions/public/request_store_pix_change.sql) | 1 | `202611260400_store_pix_change` | `app/actions/store-pix-change.ts` |
| [`public.reserve_agreement_boletos`](../../supabase/sql-functions/public/reserve_agreement_boletos.sql) | 2 | `202611260322_sale_contract_late_rates` | `lib/bank/agreement-boletos.ts` |
| [`public.reserve_automatic_entry_payment`](../../supabase/sql-functions/public/reserve_automatic_entry_payment.sql) | 1 | `202611250267_entry_and_webhook_reconciliation` | `lib/bank/entry-charge.ts` |
| [`public.reserve_customer_payment_proof`](../../supabase/sql-functions/public/reserve_customer_payment_proof.sql) | 1 | `202611210225_customer_payment_proof_cancellation` | — |
| [`public.reserve_entry_payment`](../../supabase/sql-functions/public/reserve_entry_payment.sql) | 5 | `202611250267_entry_and_webhook_reconciliation` | `lib/bank/entry-charge.ts`, `lib/bank/pix-automatic.ts` |
| [`public.reserve_installment_boleto`](../../supabase/sql-functions/public/reserve_installment_boleto.sql) | 1 | `202611160205_payment_creation_claims` | `lib/bank/boleto-charge.ts` |
| [`public.reserve_installment_bundle`](../../supabase/sql-functions/public/reserve_installment_bundle.sql) | 2 | `202611260294_consolidated_pix_replaces_asaas_boletos` | `lib/bank/bundle-charge.ts` |
| [`public.reserve_installment_cancellation`](../../supabase/sql-functions/public/reserve_installment_cancellation.sql) | 2 | `202611260402_automatic_installment_cancellation` | `lib/bank/installment-cancellation.ts` |
| [`public.reserve_installment_pix`](../../supabase/sql-functions/public/reserve_installment_pix.sql) | 3 | `202611260322_sale_contract_late_rates` | `lib/bank/installment-charge.ts` |
| [`public.reserve_manual_writeoff_for_confirmation`](../../supabase/sql-functions/public/reserve_manual_writeoff_for_confirmation.sql) | — | — | `lib/bank/manual-writeoff.ts` |
| [`public.reserve_sale_payoff`](../../supabase/sql-functions/public/reserve_sale_payoff.sql) | 2 | `202611260294_consolidated_pix_replaces_asaas_boletos` | `lib/bank/payoff-charge.ts` |
| [`public.reserve_store_fee_charge`](../../supabase/sql-functions/public/reserve_store_fee_charge.sql) | 3 | `202611280484_store_fee_batch_reservation` | `lib/bank/store-fee-charge.ts` |
| [`public.retry_store_webhook`](../../supabase/sql-functions/public/retry_store_webhook.sql) | 1 | `202611270460_store_webhook_outbox` | `app/loja/integracoes/actions.ts` |
| [`public.reverse_installment_write_off`](../../supabase/sql-functions/public/reverse_installment_write_off.sql) | 1 | `202611040064_operator_edit_undo` | `app/actions/operator-edits.ts` |
| [`public.reverse_manual_agreement_payment`](../../supabase/sql-functions/public/reverse_manual_agreement_payment.sql) | 1 | `202611060120_financial_management_actions` | — |
| [`public.reverse_manual_entry_payment`](../../supabase/sql-functions/public/reverse_manual_entry_payment.sql) | 1 | `202611040071_reverse_manual_payment` | `app/actions/payment-reversal.ts` |
| [`public.reverse_manual_payment`](../../supabase/sql-functions/public/reverse_manual_payment.sql) | 1 | `202611040071_reverse_manual_payment` | `app/actions/payment-reversal.ts` |
| [`public.schedule_overdue_reminders`](../../supabase/sql-functions/public/schedule_overdue_reminders.sql) | 6 | `202611290518_collection_ladder_eve` | `app/api/cron/notificacoes/route.ts` |
| [`public.set_agreement_max_discount`](../../supabase/sql-functions/public/set_agreement_max_discount.sql) | 3 | `202611260344_dual_financial_settings` | `app/actions/compliance.ts` |
| [`public.set_agreement_offer_rules`](../../supabase/sql-functions/public/set_agreement_offer_rules.sql) | 1 | `202611040094_ux_payments` | `app/actions/ux-payments.ts` |
| [`public.set_collection_policy`](../../supabase/sql-functions/public/set_collection_policy.sql) | 4 | `202611260344_dual_financial_settings` | `app/actions/fees.ts` |
| [`public.set_default_payment_rates`](../../supabase/sql-functions/public/set_default_payment_rates.sql) | 4 | `202611260344_dual_financial_settings` | `app/actions/stores.ts` |
| [`public.set_installment_limits`](../../supabase/sql-functions/public/set_installment_limits.sql) | 2 | `202611260319_rate_settings_step_up` | `app/actions/settings-installments.ts` |
| [`public.stale_agreement_boletos`](../../supabase/sql-functions/public/stale_agreement_boletos.sql) | 2 | `202611130184_audit_fixes` | `lib/bank/boleto-charge.ts` |
| [`public.stale_installment_boletos`](../../supabase/sql-functions/public/stale_installment_boletos.sql) | 3 | `202611130184_audit_fixes` | `lib/bank/boleto-charge.ts` |
| [`public.store_billing_block`](../../supabase/sql-functions/public/store_billing_block.sql) | 1 | `202610310013_setup_block_and_operator_whatsapp` | `app/actions/payments.ts`, `app/actions/ux-wave.ts`, `app/loja/caixa/exportar/route.ts` +10 |
| [`public.store_fee_batch_payment_context`](../../supabase/sql-functions/public/store_fee_batch_payment_context.sql) | 1 | `202611280484_store_fee_batch_reservation` | `lib/bank/store-fee-batch.ts` |
| [`public.store_network_fee_pix_page`](../../supabase/sql-functions/public/store_network_fee_pix_page.sql) | 1 | `202611280484_store_fee_batch_reservation` | `app/unidades/financeiro/mensalidades/page.tsx` |
| [`public.store_overdue_customers`](../../supabase/sql-functions/public/store_overdue_customers.sql) | 1 | `202611260404_store_overdue_customers` | `lib/queries/store-overdue.ts` |
| [`public.store_pix_change_review`](../../supabase/sql-functions/public/store_pix_change_review.sql) | 1 | `202611260400_store_pix_change` | `app/actions/store-pix-change.ts` |
| [`public.store_pix_change_status`](../../supabase/sql-functions/public/store_pix_change_status.sql) | 1 | `202611260400_store_pix_change` | `app/loja/repasses/conta/page.tsx` |
| [`public.store_receivables_calendar`](../../supabase/sql-functions/public/store_receivables_calendar.sql) | 2 | `202611250275_store_staff_capabilities` | `app/loja/recebiveis/exportar/route.ts` |
| [`public.update_store_billing_profile`](../../supabase/sql-functions/public/update_store_billing_profile.sql) | 3 | `202611260282_store_profile_contacts_only` | — |
| [`public.verify_installment_cancellation`](../../supabase/sql-functions/public/verify_installment_cancellation.sql) | 1 | `202611260325_installment_cancellation_provider` | `lib/bank/installment-cancellation.ts` |
| [`public.vintage_installment_defaults`](../../supabase/sql-functions/public/vintage_installment_defaults.sql) | 1 | `202611260455_vintage_installment_defaults` | `app/operador/safra/page.tsx`, `lib/operator/store-risk.ts` |
| [`public.withdraw_agreement_proposal`](../../supabase/sql-functions/public/withdraw_agreement_proposal.sql) | 2 | `202611040094_ux_payments` | `app/actions/operator-edits.ts` |
| [`public.write_off_installment`](../../supabase/sql-functions/public/write_off_installment.sql) | 3 | `202611260336_dual_ledger_approval` | `app/actions/compliance.ts` |
| [`public.write_off_summary`](../../supabase/sql-functions/public/write_off_summary.sql) | 1 | `202611020054_wave8_compliance_controls` | `app/operador/vencidas/portfolio.ts` |

## Crédito e análise

| Função | Versões | Última migration | Chamada pelo app |
|---|---:|---|---|
| [`private.active_contract_identity_reviews`](../../supabase/sql-functions/private/active_contract_identity_reviews.sql) | 2 | `202612110545_customer_contract_face_capture` | — |
| [`private.applicable_store_terms_document`](../../supabase/sql-functions/private/applicable_store_terms_document.sql) | 1 | `202611260364_store_terms_notice_delivery` | — |
| [`private.application_document_registered`](../../supabase/sql-functions/private/application_document_registered.sql) | 1 | `202611150193_audit_remediations` | — |
| [`private.application_external_spend`](../../supabase/sql-functions/private/application_external_spend.sql) | 1 | `202611130190_payment_capacity` | `app/operador/analise/operator-capacity-panel.tsx`, `components/operator/capacity-card.tsx` |
| [`private.applications_set_field_agent`](../../supabase/sql-functions/private/applications_set_field_agent.sql) | 2 | `202611260280_field_company_intake` | — |
| [`private.apply_contract_identity_default`](../../supabase/sql-functions/private/apply_contract_identity_default.sql) | 1 | `202611300532_owner_operating_settings` | — |
| [`private.apply_decision`](../../supabase/sql-functions/private/apply_decision.sql) | 3 | `202611260315_store_credit_portfolio` | — |
| [`private.auto_approve_personal_application`](../../supabase/sql-functions/private/auto_approve_personal_application.sql) | 3 | `202611300529_auto_approval_payment_capacity` | — |
| [`private.auto_assign_application`](../../supabase/sql-functions/private/auto_assign_application.sql) | 1 | `202611120168_credit_workflow` | — |
| [`private.bind_contract_identity_verification`](../../supabase/sql-functions/private/bind_contract_identity_verification.sql) | 2 | `202611260351_contract_identity_context` | — |
| [`private.bureau_apply_reuse`](../../supabase/sql-functions/private/bureau_apply_reuse.sql) | 1 | `202611040069_bureau_reuse` | — |
| [`private.bureau_price_items`](../../supabase/sql-functions/private/bureau_price_items.sql) | 1 | `202611040068_credit_bureau` | — |
| [`private.bureau_reuse_source`](../../supabase/sql-functions/private/bureau_reuse_source.sql) | 2 | `202611260338_limit_bureau_report_reuse` | — |
| [`private.bureau_store_price`](../../supabase/sql-functions/private/bureau_store_price.sql) | 1 | `202611040068_credit_bureau` | — |
| [`private.can_see_application`](../../supabase/sql-functions/private/can_see_application.sql) | 1 | `202611130184_audit_fixes` | — |
| [`private.cancel_application`](../../supabase/sql-functions/private/cancel_application.sql) | — | — | `app/actions/cancellations.ts` |
| [`private.capacity_adjustments_immutable`](../../supabase/sql-functions/private/capacity_adjustments_immutable.sql) | 1 | `202611130190_payment_capacity` | — |
| [`private.capacity_snapshots_immutable`](../../supabase/sql-functions/private/capacity_snapshots_immutable.sql) | 1 | `202611280511_review_followups` | — |
| [`private.claim_bureau_consultation_request`](../../supabase/sql-functions/private/claim_bureau_consultation_request.sql) | 1 | `202611160204_bureau_guardrails` | — |
| [`private.clear_mismatched_application_phone_unit`](../../supabase/sql-functions/private/clear_mismatched_application_phone_unit.sql) | 1 | `202612100544_cellular_imei_reservations` | — |
| [`private.contract_identity_context`](../../supabase/sql-functions/private/contract_identity_context.sql) | 1 | `202611260351_contract_identity_context` | — |
| [`private.create_store_credit_topup`](../../supabase/sql-functions/private/create_store_credit_topup.sql) | 2 | `202611280508_store_operational_payment_records` | `lib/bank/store-credit-charge.ts` |
| [`private.credit_product_metrics_enabled`](../../supabase/sql-functions/private/credit_product_metrics_enabled.sql) | 1 | `202611270438_credit_product_events` | — |
| [`private.credit_second_review_target`](../../supabase/sql-functions/private/credit_second_review_target.sql) | 1 | `202611270475_analysis_claim_and_credit_second_review` | — |
| [`private.crm_application_state_guard`](../../supabase/sql-functions/private/crm_application_state_guard.sql) | 1 | `202611060119_crm_management_actions` | — |
| [`private.crm_can_application`](../../supabase/sql-functions/private/crm_can_application.sql) | 1 | `202611060119_crm_management_actions` | — |
| [`private.current_store_terms_document`](../../supabase/sql-functions/private/current_store_terms_document.sql) | 1 | `202611260327_store_terms_signing` | — |
| [`private.customer_similarity_digest`](../../supabase/sql-functions/private/customer_similarity_digest.sql) | 1 | `202611260460_customer_similarity_index` | — |
| [`private.customer_similarity_enqueue`](../../supabase/sql-functions/private/customer_similarity_enqueue.sql) | 1 | `202611260460_customer_similarity_index` | — |
| [`private.customer_similarity_legacy_review`](../../supabase/sql-functions/private/customer_similarity_legacy_review.sql) | 1 | `202611260461_customer_similarity_review` | — |
| [`private.customer_similarity_phone`](../../supabase/sql-functions/private/customer_similarity_phone.sql) | 1 | `202611260460_customer_similarity_index` | — |
| [`private.external_spend_limit_cents`](../../supabase/sql-functions/private/external_spend_limit_cents.sql) | 1 | `202611130190_payment_capacity` | — |
| [`private.field_opportunity_link_application`](../../supabase/sql-functions/private/field_opportunity_link_application.sql) | 2 | `202611260280_field_company_intake` | — |
| [`private.finish_bureau_consultation_request`](../../supabase/sql-functions/private/finish_bureau_consultation_request.sql) | 1 | `202611160204_bureau_guardrails` | — |
| [`private.guard_customer_identity_contacts`](../../supabase/sql-functions/private/guard_customer_identity_contacts.sql) | 2 | `202611260440_optional_customer_email` | — |
| [`private.insert_credit_product_event`](../../supabase/sql-functions/private/insert_credit_product_event.sql) | 1 | `202611270438_credit_product_events` | — |
| [`private.insert_pre_application`](../../supabase/sql-functions/private/insert_pre_application.sql) | 3 | `202611280497_validate_ficha_postal_code` | — |
| [`private.limit_operator_saved_filters`](../../supabase/sql-functions/private/limit_operator_saved_filters.sql) | 1 | `202611050117_operator_saved_filters` | — |
| [`private.limit_store_saved_filters`](../../supabase/sql-functions/private/limit_store_saved_filters.sql) | 1 | `202611120177_store_saved_filters_groups` | — |
| [`private.lock_application_customer`](../../supabase/sql-functions/private/lock_application_customer.sql) | 1 | `202611010016_store_resubmission_and_forecast` | — |
| [`private.lock_customer_under_review`](../../supabase/sql-functions/private/lock_customer_under_review.sql) | 2 | `202611060119_crm_management_actions` | — |
| [`private.notify_contract_identity_review`](../../supabase/sql-functions/private/notify_contract_identity_review.sql) | 1 | `202612220553_contract_identity_status_visibility` | — |
| [`private.notify_document_flag`](../../supabase/sql-functions/private/notify_document_flag.sql) | 1 | `202611010029_panel_improvements` | — |
| [`private.open_principal_for_cpf`](../../supabase/sql-functions/private/open_principal_for_cpf.sql) | 2 | `202611260315_store_credit_portfolio` | — |
| [`private.person_document`](../../supabase/sql-functions/private/person_document.sql) | 2 | `202611030061_alphanumeric_cnpj` | — |
| [`private.post_application_attachment_before_operator_scope`](../../supabase/sql-functions/private/post_application_attachment_before_operator_scope.sql) | — | — | — |
| [`private.pre_application_visible`](../../supabase/sql-functions/private/pre_application_visible.sql) | 1 | `202611250275_store_staff_capabilities` | — |
| [`private.preview_store_product_import`](../../supabase/sql-functions/private/preview_store_product_import.sql) | 2 | `202611270443_store_api_product_write` | `app/loja/produtos/importar/actions.ts` |
| [`private.publish_store_application_refresh`](../../supabase/sql-functions/private/publish_store_application_refresh.sql) | 2 | `202612220558_online_form_application_conversion` | — |
| [`private.queue_preapproval_notice`](../../supabase/sql-functions/private/queue_preapproval_notice.sql) | 1 | `202611040097_ux_customer` | — |
| [`private.record_application_product_events`](../../supabase/sql-functions/private/record_application_product_events.sql) | 2 | `202611270447_product_draft_abandonments` | — |
| [`private.record_data_export_before_operator_cpf`](../../supabase/sql-functions/private/record_data_export_before_operator_cpf.sql) | — | — | — |
| [`private.record_decision_product_event`](../../supabase/sql-functions/private/record_decision_product_event.sql) | 1 | `202611270438_credit_product_events` | — |
| [`private.release_application_phone_unit`](../../supabase/sql-functions/private/release_application_phone_unit.sql) | 1 | `202612100544_cellular_imei_reservations` | — |
| [`private.require_terms_for_new_application`](../../supabase/sql-functions/private/require_terms_for_new_application.sql) | 1 | `202611260328_require_current_store_terms` | — |
| [`private.reserve_application_phone_unit`](../../supabase/sql-functions/private/reserve_application_phone_unit.sql) | 1 | `202612100544_cellular_imei_reservations` | — |
| [`private.review_dual_approval`](../../supabase/sql-functions/private/review_dual_approval.sql) | 3 | `202611260340_asaas_installment_refunds` | — |
| [`private.set_application_customer_price_commission`](../../supabase/sql-functions/private/set_application_customer_price_commission.sql) | 1 | `202611260332_customer_price_commission` | — |
| [`private.settings_values_for_review`](../../supabase/sql-functions/private/settings_values_for_review.sql) | 1 | `202611260344_dual_financial_settings` | — |
| [`private.start_store_consultation`](../../supabase/sql-functions/private/start_store_consultation.sql) | 1 | `202611250275_store_staff_capabilities` | `app/actions/bureau.ts` |
| [`private.store_credit_move`](../../supabase/sql-functions/private/store_credit_move.sql) | 2 | `202611040091_ux_store` | — |
| [`private.submit_application_impl`](../../supabase/sql-functions/private/submit_application_impl.sql) | 1 | `202611260287_grouped_bank_statements` | — |
| [`private.unit_application_open`](../../supabase/sql-functions/private/unit_application_open.sql) | 2 | `202611250275_store_staff_capabilities` | — |
| [`private.unit_can_upload_application`](../../supabase/sql-functions/private/unit_can_upload_application.sql) | 1 | `202611250275_store_staff_capabilities` | — |
| [`private.valid_cpf`](../../supabase/sql-functions/private/valid_cpf.sql) | 1 | `202611010032_store_full_registration` | — |
| [`private.valid_store_signup_identity`](../../supabase/sql-functions/private/valid_store_signup_identity.sql) | 1 | `202611050102_store_signup_documents` | — |
| [`public.add_application_note`](../../supabase/sql-functions/public/add_application_note.sql) | 1 | `202611010029_panel_improvements` | `app/actions/improvements.ts` |
| [`public.add_capacity_adjustment`](../../supabase/sql-functions/public/add_capacity_adjustment.sql) | 1 | `202611130190_payment_capacity` | `app/actions/capacity.ts` |
| [`public.add_cpf_restriction`](../../supabase/sql-functions/public/add_cpf_restriction.sql) | 1 | `202611010028_restrictions_support_collection_messages` | `app/actions/credit-lists.ts`, `app/actions/operations.ts` |
| [`public.adjust_store_credit`](../../supabase/sql-functions/public/adjust_store_credit.sql) | 1 | `202611040068_credit_bureau` | `app/actions/bureau.ts` |
| [`public.ai_review_identity`](../../supabase/sql-functions/public/ai_review_identity.sql) | 1 | `202611040090_ai_document_review` | `app/api/cron/analise-ia/route.ts`, `lib/ai/document-precheck.ts` |
| [`public.ai_review_input`](../../supabase/sql-functions/public/ai_review_input.sql) | 1 | `202611030057_ai_review_auto_approval` | `app/api/cron/analise-ia/route.ts` |
| [`public.ai_review_queue`](../../supabase/sql-functions/public/ai_review_queue.sql) | 3 | `202611280493_ai_queue_depth` | `app/api/cron/analise-ia/route.ts` |
| [`public.application_attention_signals`](../../supabase/sql-functions/public/application_attention_signals.sql) | 3 | `202612160546_credcompras_name` | `app/operador/analise/analysis-view.tsx`, `lib/operator/load-application.ts` |
| [`public.application_external_spend`](../../supabase/sql-functions/public/application_external_spend.sql) | 1 | `202611130190_payment_capacity` | `app/operador/analise/operator-capacity-panel.tsx`, `components/operator/capacity-card.tsx` |
| [`public.application_income_commitment`](../../supabase/sql-functions/public/application_income_commitment.sql) | 2 | `202611030057_ai_review_auto_approval` | `app/operador/analise/analysis-view.tsx`, `lib/capacity/load.ts`, `lib/operator/load-application.ts` |
| [`public.application_request_list`](../../supabase/sql-functions/public/application_request_list.sql) | 4 | `202611270473_operator_proposal_cpf_boundary` | `lib/queries/applications.ts` |
| [`public.assign_application`](../../supabase/sql-functions/public/assign_application.sql) | 1 | `202611010029_panel_improvements` | `app/actions/credit-lists.ts`, `app/actions/credit-queue.ts`, `app/actions/improvements.ts` +1 |
| [`public.assign_store_pre_application`](../../supabase/sql-functions/public/assign_store_pre_application.sql) | 1 | `202611250275_store_staff_capabilities` | `app/actions/store-tools.ts` |
| [`public.attach_consultation_provider`](../../supabase/sql-functions/public/attach_consultation_provider.sql) | 2 | `202611160204_bureau_guardrails` | `lib/bureau/run.ts` |
| [`public.auto_approve_application`](../../supabase/sql-functions/public/auto_approve_application.sql) | 3 | `202611250271_company_buyer` | `app/api/cron/analise-ia/route.ts` |
| [`public.bulk_store_pre_applications`](../../supabase/sql-functions/public/bulk_store_pre_applications.sql) | 1 | `202611260394_bulk_store_pre_applications` | `app/actions/store-tools.ts` |
| [`public.bureau_period_summary`](../../supabase/sql-functions/public/bureau_period_summary.sql) | 1 | `202611040072_money_summaries` | `app/operador/consultas/bureau-view.tsx` |
| [`public.cancel_application`](../../supabase/sql-functions/public/cancel_application.sql) | 4 | `202611250275_store_staff_capabilities` | `app/actions/cancellations.ts` |
| [`public.case_followup_customer_decisions`](../../supabase/sql-functions/public/case_followup_customer_decisions.sql) | 1 | `202611090132_case_followup` | — |
| [`public.claim_ai_review`](../../supabase/sql-functions/public/claim_ai_review.sql) | 2 | `202611250271_company_buyer` | `app/api/cron/analise-ia/route.ts` |
| [`public.claim_bureau_consultation_submission`](../../supabase/sql-functions/public/claim_bureau_consultation_submission.sql) | 1 | `202611160204_bureau_guardrails` | — |
| [`public.claim_document_precheck`](../../supabase/sql-functions/public/claim_document_precheck.sql) | 2 | `202611250278_store_reporting_scopes` | `lib/ai/document-precheck.ts` |
| [`public.claim_expired_store_signup_document_uploads`](../../supabase/sql-functions/public/claim_expired_store_signup_document_uploads.sql) | 1 | `202611050111_store_signup_upload_reservations` | `lib/store/signup-document-cleanup.ts` |
| [`public.claim_identity_capture`](../../supabase/sql-functions/public/claim_identity_capture.sql) | 4 | `202611260350_identity_capture_refund` | `app/api/identidade/[token]/route.ts` |
| [`public.claim_next_analysis_application`](../../supabase/sql-functions/public/claim_next_analysis_application.sql) | 1 | `202611270475_analysis_claim_and_credit_second_review` | `app/actions/credit-queue.ts` |
| [`public.claim_statement_extraction`](../../supabase/sql-functions/public/claim_statement_extraction.sql) | 1 | `202611130190_payment_capacity` | `lib/ai/statement-extraction.ts` |
| [`public.cleanup_stale_identity_captures`](../../supabase/sql-functions/public/cleanup_stale_identity_captures.sql) | 1 | `202611220246_identity_capture_lease_cleanup` | — |
| [`public.contract_identity_artifacts_for_cleanup`](../../supabase/sql-functions/public/contract_identity_artifacts_for_cleanup.sql) | 2 | `202612090543_identity_evidence_retention` | — |
| [`public.contract_identity_auto_input`](../../supabase/sql-functions/public/contract_identity_auto_input.sql) | 1 | `202611300533_contract_identity_auto_review` | `lib/identity/contract-auto-review.ts` |
| [`public.contract_identity_portal_state`](../../supabase/sql-functions/public/contract_identity_portal_state.sql) | 1 | `202611260352_contract_identity_review` | `app/api/identidade/contrato/[token]/route.ts`, `app/c/[token]/page.tsx` |
| [`public.convert_pre_application`](../../supabase/sql-functions/public/convert_pre_application.sql) | 1 | `202612220558_online_form_application_conversion` | — |
| [`public.cpf_credit_exposure`](../../supabase/sql-functions/public/cpf_credit_exposure.sql) | 1 | `202611260314_cpf_credit_limit_decision` | `app/operador/analise/analysis-view.tsx`, `lib/operator/load-application.ts` |
| [`public.cpf_restriction_links`](../../supabase/sql-functions/public/cpf_restriction_links.sql) | 1 | `202611120168_credit_workflow` | `app/operador/restricoes/page.tsx` |
| [`public.create_identity_capture`](../../supabase/sql-functions/public/create_identity_capture.sql) | 3 | `202611250278_store_reporting_scopes` | `app/actions/identity.ts` |
| [`public.create_store_credit_topup`](../../supabase/sql-functions/public/create_store_credit_topup.sql) | 3 | `202611250275_store_staff_capabilities` | `lib/bank/store-credit-charge.ts` |
| [`public.credit_second_review_status`](../../supabase/sql-functions/public/credit_second_review_status.sql) | 1 | `202611270475_analysis_claim_and_credit_second_review` | `lib/operator/load-application.ts` |
| [`public.customer_preapproval`](../../supabase/sql-functions/public/customer_preapproval.sql) | 1 | `202611040078_cpf_preapprovals` | — |
| [`public.expire_application_approvals`](../../supabase/sql-functions/public/expire_application_approvals.sql) | 1 | `202611260301_application_approval_expiry` | `app/api/cron/notificacoes/route.ts` |
| [`public.expire_cpf_restrictions`](../../supabase/sql-functions/public/expire_cpf_restrictions.sql) | 1 | `202611120168_credit_workflow` | `app/api/cron/notificacoes/route.ts` |
| [`public.field_commission_statement`](../../supabase/sql-functions/public/field_commission_statement.sql) | 2 | `202611260298_field_commission_policy` | `app/rua/comissoes/informe/route.ts`, `app/rua/comissoes/page.tsx` |
| [`public.finish_consultation`](../../supabase/sql-functions/public/finish_consultation.sql) | 1 | `202611040068_credit_bureau` | `lib/bureau/run.ts` |
| [`public.finish_identity_capture`](../../supabase/sql-functions/public/finish_identity_capture.sql) | 4 | `202611260350_identity_capture_refund` | `app/api/identidade/[token]/route.ts` |
| [`public.finish_store_signup_document_upload_cleanup`](../../supabase/sql-functions/public/finish_store_signup_document_upload_cleanup.sql) | 1 | `202611050111_store_signup_upload_reservations` | `lib/store/signup-document-cleanup.ts` |
| [`public.flag_document`](../../supabase/sql-functions/public/flag_document.sql) | 1 | `202611010029_panel_improvements` | `app/actions/credit-queue.ts`, `app/actions/improvements.ts` |
| [`public.get_bureau_consultation_result`](../../supabase/sql-functions/public/get_bureau_consultation_result.sql) | 1 | `202611230262_bureau_submission_reconciliation` | `app/loja/consultas/[id]/page.tsx`, `app/operador/consultas/[id]/page.tsx`, `components/operator/bureau-card.tsx` |
| [`public.grant_cpf_preapproval`](../../supabase/sql-functions/public/grant_cpf_preapproval.sql) | 1 | `202611040078_cpf_preapprovals` | `app/actions/preapprovals.ts` |
| [`public.identity_capture_info`](../../supabase/sql-functions/public/identity_capture_info.sql) | 2 | `202611210220_identity_capture_leases` | `app/api/identidade/[token]/route.ts`, `app/identidade/[token]/page.tsx` |
| [`public.list_contract_identity_reviews`](../../supabase/sql-functions/public/list_contract_identity_reviews.sql) | 3 | `202612220553_contract_identity_status_visibility` | `app/operador/caixa/inbox-view.tsx`, `app/operador/identidade/page.tsx`, `lib/nav-counts.ts` |
| [`public.manage_application_record`](../../supabase/sql-functions/public/manage_application_record.sql) | 4 | `202611260301_application_approval_expiry` | `app/actions/application-management.ts` |
| [`public.mark_bureau_submission_uncertain`](../../supabase/sql-functions/public/mark_bureau_submission_uncertain.sql) | 1 | `202611230262_bureau_submission_reconciliation` | `lib/bureau/run.ts` |
| [`public.notify_expiring_preapprovals`](../../supabase/sql-functions/public/notify_expiring_preapprovals.sql) | 2 | `202611280511_review_followups` | `app/api/cron/notificacoes/route.ts` |
| [`public.open_contract_identity_review_artifact`](../../supabase/sql-functions/public/open_contract_identity_review_artifact.sql) | 2 | `202612090543_identity_evidence_retention` | `app/api/operador/identidade/[id]/[artifact]/route.ts` |
| [`public.operator_change_preapproval_batch`](../../supabase/sql-functions/public/operator_change_preapproval_batch.sql) | 1 | `202611270449_preapproval_batch` | `app/actions/credit-lists.ts` |
| [`public.operator_cpf_principal`](../../supabase/sql-functions/public/operator_cpf_principal.sql) | 1 | `202611260433_operator_cpf_overview` | `app/operador/cpf/r/[ref]/page.tsx` |
| [`public.operator_customer_duplicate_review`](../../supabase/sql-functions/public/operator_customer_duplicate_review.sql) | 1 | `202611260416_customer_duplicate_review_requests` | `components/operator/customer-duplicate-review.tsx` |
| [`public.operator_customer_similarity_badges`](../../supabase/sql-functions/public/operator_customer_similarity_badges.sql) | 1 | `202611260461_customer_similarity_review` | `lib/operator/load-application.ts`, `lib/operator/load-queue.ts` |
| [`public.operator_customer_similarity_comparison`](../../supabase/sql-functions/public/operator_customer_similarity_comparison.sql) | 1 | `202611260461_customer_similarity_review` | `app/operador/cadastros-parecidos/page.tsx` |
| [`public.operator_customer_similarity_groups`](../../supabase/sql-functions/public/operator_customer_similarity_groups.sql) | 1 | `202611260461_customer_similarity_review` | `app/operador/cadastros-parecidos/page.tsx` |
| [`public.operator_link_customer_similarity`](../../supabase/sql-functions/public/operator_link_customer_similarity.sql) | 1 | `202611260461_customer_similarity_review` | `app/actions/sales-customers.ts` |
| [`public.operator_preapproval_campaign`](../../supabase/sql-functions/public/operator_preapproval_campaign.sql) | 1 | `202611260286_operator_scale` | `app/operador/pre-aprovados/campanha/route.ts` |
| [`public.operator_preapproval_candidates`](../../supabase/sql-functions/public/operator_preapproval_candidates.sql) | 1 | `202611260286_operator_scale` | — |
| [`public.operator_preapproval_list`](../../supabase/sql-functions/public/operator_preapproval_list.sql) | 1 | `202611040078_cpf_preapprovals` | `app/operador/pre-aprovados/page.tsx` |
| [`public.operator_preapproval_summary`](../../supabase/sql-functions/public/operator_preapproval_summary.sql) | 1 | `202611260286_operator_scale` | — |
| [`public.operator_review_customer_similarity`](../../supabase/sql-functions/public/operator_review_customer_similarity.sql) | 1 | `202611260461_customer_similarity_review` | `app/actions/sales-customers.ts` |
| [`public.operator_review_times`](../../supabase/sql-functions/public/operator_review_times.sql) | 1 | `202611040084_operator_wave` | `app/operador/painel/dashboard-view.tsx` |
| [`public.operator_statement_ai_usage`](../../supabase/sql-functions/public/operator_statement_ai_usage.sql) | 1 | `202611270469_operator_statement_ai_usage` | `lib/operator/receipt-components.ts` |
| [`public.orphan_application_chat_objects`](../../supabase/sql-functions/public/orphan_application_chat_objects.sql) | 1 | `202611120180_chat_attachments_and_tools` | `app/api/cron/notificacoes/route.ts` |
| [`public.orphan_document_objects`](../../supabase/sql-functions/public/orphan_document_objects.sql) | 3 | `202612220559_keep_online_form_documents` | `app/api/cron/notificacoes/route.ts` |
| [`public.portal_accept_contract_with_identity`](../../supabase/sql-functions/public/portal_accept_contract_with_identity.sql) | 1 | `202611260351_contract_identity_context` | — |
| [`public.post_application_attachment`](../../supabase/sql-functions/public/post_application_attachment.sql) | 4 | `202611260462_operator_credit_file_boundary` | `app/api/solicitacoes/anexo/route.ts` |
| [`public.post_application_message`](../../supabase/sql-functions/public/post_application_message.sql) | 3 | `202611250275_store_staff_capabilities` | `app/actions/store-tools.ts`, `app/actions/wave2.ts` |
| [`public.preview_store_company_contact_import`](../../supabase/sql-functions/public/preview_store_company_contact_import.sql) | 1 | `202612040535_store_company_contacts` | `app/loja/clientes/empresas/actions.ts` |
| [`public.preview_store_customer_import`](../../supabase/sql-functions/public/preview_store_customer_import.sql) | 5 | `202611270444_store_api_customer_write` | `app/loja/clientes/importar/actions.ts` |
| [`public.preview_store_nfe_import`](../../supabase/sql-functions/public/preview_store_nfe_import.sql) | 1 | `202611260445_store_nfe_catalog_import` | `app/loja/produtos/importar/nfe/actions.ts` |
| [`public.preview_store_product_import`](../../supabase/sql-functions/public/preview_store_product_import.sql) | 5 | `202611260445_store_nfe_catalog_import` | `app/loja/produtos/importar/actions.ts` |
| [`public.purge_expired_application_documents`](../../supabase/sql-functions/public/purge_expired_application_documents.sql) | 2 | `202611060127_document_retention` | `app/api/cron/notificacoes/route.ts` |
| [`public.rate_application`](../../supabase/sql-functions/public/rate_application.sql) | 1 | `202611010029_panel_improvements` | `app/actions/improvements.ts` |
| [`public.record_contract_identity_auto_review`](../../supabase/sql-functions/public/record_contract_identity_auto_review.sql) | 1 | `202611300533_contract_identity_auto_review` | `lib/identity/contract-auto-review.ts` |
| [`public.record_credit_second_review`](../../supabase/sql-functions/public/record_credit_second_review.sql) | 1 | `202611270475_analysis_claim_and_credit_second_review` | `app/actions/improvements.ts` |
| [`public.refresh_customer_similarity_signals`](../../supabase/sql-functions/public/refresh_customer_similarity_signals.sql) | 1 | `202611260460_customer_similarity_index` | `app/api/cron/saude/route.ts` |
| [`public.release_ai_review_claim`](../../supabase/sql-functions/public/release_ai_review_claim.sql) | 1 | `202611150193_audit_remediations` | `app/api/cron/analise-ia/route.ts` |
| [`public.release_identity_capture`](../../supabase/sql-functions/public/release_identity_capture.sql) | 5 | `202611260350_identity_capture_refund` | `app/api/identidade/[token]/route.ts` |
| [`public.release_store_signup_document_upload`](../../supabase/sql-functions/public/release_store_signup_document_upload.sql) | 1 | `202611050111_store_signup_upload_reservations` | `app/actions/store-signup.ts` |
| [`public.remove_cpf_restriction`](../../supabase/sql-functions/public/remove_cpf_restriction.sql) | 1 | `202611010028_restrictions_support_collection_messages` | `app/actions/operations.ts` |
| [`public.renew_identity_capture_lease`](../../supabase/sql-functions/public/renew_identity_capture_lease.sql) | 2 | `202611260350_identity_capture_refund` | `app/api/identidade/[token]/route.ts` |
| [`public.reopen_application`](../../supabase/sql-functions/public/reopen_application.sql) | 1 | `202611010029_panel_improvements` | `app/actions/improvements.ts` |
| [`public.reopen_reconciliation_review`](../../supabase/sql-functions/public/reopen_reconciliation_review.sql) | 2 | `202611260320_reconciliation_step_up` | — |
| [`public.request_customer_duplicate_review`](../../supabase/sql-functions/public/request_customer_duplicate_review.sql) | 1 | `202611260416_customer_duplicate_review_requests` | `app/actions/customer-duplicate-review.ts` |
| [`public.reserve_contract_identity_document_ocr`](../../supabase/sql-functions/public/reserve_contract_identity_document_ocr.sql) | 2 | `202611300533_contract_identity_auto_review` | `app/operador/identidade/actions.ts` |
| [`public.reserve_store_signup_document_upload`](../../supabase/sql-functions/public/reserve_store_signup_document_upload.sql) | 1 | `202611050111_store_signup_upload_reservations` | `app/actions/admin-management.ts`, `app/actions/store-signup.ts` |
| [`public.resolve_bureau_submission_uncertain`](../../supabase/sql-functions/public/resolve_bureau_submission_uncertain.sql) | 1 | `202611230262_bureau_submission_reconciliation` | `app/actions/bureau.ts` |
| [`public.review_application`](../../supabase/sql-functions/public/review_application.sql) | 7 | `202611050109_review_documents_atomic` | — |
| [`public.review_company_application`](../../supabase/sql-functions/public/review_company_application.sql) | 1 | `202611250271_company_buyer` | — |
| [`public.review_contract_identity`](../../supabase/sql-functions/public/review_contract_identity.sql) | 1 | `202611260352_contract_identity_review` | `app/operador/identidade/actions.ts` |
| [`public.review_reconciliation_item`](../../supabase/sql-functions/public/review_reconciliation_item.sql) | 2 | `202611060123_payment_completion` | `app/actions/reconciliation.ts` |
| [`public.review_store_terms_closure`](../../supabase/sql-functions/public/review_store_terms_closure.sql) | 1 | `202611260369_review_store_terms_closure` | `app/actions/store-terms-closure.ts` |
| [`public.review_store_terms_representation`](../../supabase/sql-functions/public/review_store_terms_representation.sql) | 1 | `202611260330_store_terms_representation` | `app/actions/store-terms-representation.ts` |
| [`public.revoke_cpf_preapproval`](../../supabase/sql-functions/public/revoke_cpf_preapproval.sql) | 1 | `202611040078_cpf_preapprovals` | `app/actions/preapprovals.ts` |
| [`public.sale_cancellation_preview`](../../supabase/sql-functions/public/sale_cancellation_preview.sql) | 3 | `202611250278_store_reporting_scopes` | `lib/operator/load-application.ts`, `lib/store/load-application.ts` |
| [`public.save_application_checklist`](../../supabase/sql-functions/public/save_application_checklist.sql) | 1 | `202611010029_panel_improvements` | `app/actions/credit-queue.ts`, `app/actions/improvements.ts` |
| [`public.save_capacity_snapshot`](../../supabase/sql-functions/public/save_capacity_snapshot.sql) | 2 | `202611150193_audit_remediations` | `lib/capacity/load.ts` |
| [`public.save_store_application_draft`](../../supabase/sql-functions/public/save_store_application_draft.sql) | 1 | `202611270477_atomic_store_application_draft` | `app/actions/applications.ts` |
| [`public.set_application_phone_unit`](../../supabase/sql-functions/public/set_application_phone_unit.sql) | 1 | `202612100544_cellular_imei_reservations` | `app/actions/applications.ts` |
| [`public.set_application_priority`](../../supabase/sql-functions/public/set_application_priority.sql) | 1 | `202611120168_credit_workflow` | `app/actions/application-detail.ts`, `app/actions/credit-queue.ts` |
| [`public.set_bureau_bundles`](../../supabase/sql-functions/public/set_bureau_bundles.sql) | 1 | `202611040091_ux_store` | `app/actions/ux-wave.ts` |
| [`public.set_bureau_reuse_days`](../../supabase/sql-functions/public/set_bureau_reuse_days.sql) | 2 | `202611260338_limit_bureau_report_reuse` | — |
| [`public.set_bureau_settings`](../../supabase/sql-functions/public/set_bureau_settings.sql) | 1 | `202611040068_credit_bureau` | — |
| [`public.set_bureau_settings_full`](../../supabase/sql-functions/public/set_bureau_settings_full.sql) | 2 | `202611260338_limit_bureau_report_reuse` | `app/actions/bureau.ts` |
| [`public.set_cpf_credit_limit`](../../supabase/sql-functions/public/set_cpf_credit_limit.sql) | 3 | `202611260317_credit_policy_step_up` | `app/actions/improvements.ts` |
| [`public.set_credit_second_review_threshold`](../../supabase/sql-functions/public/set_credit_second_review_threshold.sql) | 1 | `202611270475_analysis_claim_and_credit_second_review` | `app/actions/flow.ts` |
| [`public.set_dual_approval_limit`](../../supabase/sql-functions/public/set_dual_approval_limit.sql) | 1 | `202611260335_dual_advance_approval` | `app/actions/ux-payments.ts` |
| [`public.set_pre_application_extras`](../../supabase/sql-functions/public/set_pre_application_extras.sql) | 3 | `202611290521_pre_application_extras_service` | `app/api/ficha/[slug]/route.ts` |
| [`public.set_pre_application_status`](../../supabase/sql-functions/public/set_pre_application_status.sql) | 3 | `202611250275_store_staff_capabilities` | `app/actions/store-edits.ts`, `app/actions/store-tools.ts` |
| [`public.set_requested_documents`](../../supabase/sql-functions/public/set_requested_documents.sql) | 1 | `202611010033_requested_docs_receipts_upload_verify` | — |
| [`public.set_store_credit_alert`](../../supabase/sql-functions/public/set_store_credit_alert.sql) | 1 | `202611040091_ux_store` | `app/actions/ux-wave.ts` |
| [`public.set_store_credit_portfolio`](../../supabase/sql-functions/public/set_store_credit_portfolio.sql) | 1 | `202611260315_store_credit_portfolio` | `app/actions/improvements.ts` |
| [`public.start_application_review`](../../supabase/sql-functions/public/start_application_review.sql) | 3 | `202611030058_operator_flow_fixes` | `app/actions/applications.ts` |
| [`public.start_customer_registration_with_document`](../../supabase/sql-functions/public/start_customer_registration_with_document.sql) | 1 | `202611260284_customer_registration_documents` | `app/api/cliente/cadastro/route.ts` |
| [`public.start_operator_consultation`](../../supabase/sql-functions/public/start_operator_consultation.sql) | 4 | `202611160204_bureau_guardrails` | `app/actions/bureau.ts` |
| [`public.start_operator_free_consultation`](../../supabase/sql-functions/public/start_operator_free_consultation.sql) | 4 | `202611210219_operator_free_consultation_purpose` | `app/actions/bureau.ts` |
| [`public.start_store_consultation`](../../supabase/sql-functions/public/start_store_consultation.sql) | 5 | `202611250275_store_staff_capabilities` | `app/actions/bureau.ts` |
| [`public.statement_extraction_queue`](../../supabase/sql-functions/public/statement_extraction_queue.sql) | 3 | `202611280493_ai_queue_depth` | `lib/ai/statement-extraction.ts` |
| [`public.store_company_preapproval_list`](../../supabase/sql-functions/public/store_company_preapproval_list.sql) | 1 | `202612090542_company_preapprovals` | `app/loja/pre-aprovados/page.tsx` |
| [`public.store_cpf_lookup`](../../supabase/sql-functions/public/store_cpf_lookup.sql) | 2 | `202611250275_store_staff_capabilities` | `app/actions/store-tools.ts` |
| [`public.store_cpf_preapproval`](../../supabase/sql-functions/public/store_cpf_preapproval.sql) | 2 | `202611250275_store_staff_capabilities` | `app/actions/store-tools.ts`, `app/loja/solicitacoes/nova/page.tsx` |
| [`public.store_credit_portfolios`](../../supabase/sql-functions/public/store_credit_portfolios.sql) | 1 | `202611260315_store_credit_portfolio` | `app/operador/analise/analysis-view.tsx`, `lib/operator/load-application.ts`, `lib/operator/load-queue.ts` +1 |
| [`public.store_customer_preapprovals`](../../supabase/sql-functions/public/store_customer_preapprovals.sql) | 2 | `202611250275_store_staff_capabilities` | `app/loja/recompra/page.tsx` |
| [`public.store_pre_application_assignees`](../../supabase/sql-functions/public/store_pre_application_assignees.sql) | 1 | `202611250275_store_staff_capabilities` | `app/loja/fichas/page.tsx` |
| [`public.store_preapproval_list`](../../supabase/sql-functions/public/store_preapproval_list.sql) | 1 | `202612090541_store_preapproval_list` | `app/loja/pre-aprovados/page.tsx` |
| [`public.store_terms_closure_preview`](../../supabase/sql-functions/public/store_terms_closure_preview.sql) | 2 | `202611270471_store_terms_closure_preview_request` | `app/operador/configuracoes/contratos-loja/encerramento/page.tsx` |
| [`public.submit_application`](../../supabase/sql-functions/public/submit_application.sql) | 7 | `202611250275_store_staff_capabilities` | `app/actions/applications.ts` |
| [`public.submit_contract_identity_capture`](../../supabase/sql-functions/public/submit_contract_identity_capture.sql) | 3 | `202611300533_contract_identity_auto_review` | `app/api/identidade/contrato/[token]/route.ts` |
| [`public.submit_field_pre_application`](../../supabase/sql-functions/public/submit_field_pre_application.sql) | 3 | `202611210217_pre_application_payload_fingerprint` | `app/actions/field.ts` |
| [`public.submit_pre_application`](../../supabase/sql-functions/public/submit_pre_application.sql) | 4 | `202611210217_pre_application_payload_fingerprint` | `app/api/ficha/[slug]/route.ts` |
| [`public.sync_bureau_items`](../../supabase/sql-functions/public/sync_bureau_items.sql) | 1 | `202611040068_credit_bureau` | `lib/bureau/run.ts` |
| [`public.touch_application_view`](../../supabase/sql-functions/public/touch_application_view.sql) | 1 | `202611120168_credit_workflow` | `app/actions/credit-queue.ts` |
| [`public.update_cpf_restriction`](../../supabase/sql-functions/public/update_cpf_restriction.sql) | 1 | `202611120168_credit_workflow` | `app/actions/credit-lists.ts` |
| [`public.update_preapproval`](../../supabase/sql-functions/public/update_preapproval.sql) | 2 | `202611120175_security_fixes` | `app/actions/credit-lists.ts` |

## Vendas, contratos e catálogo

| Função | Versões | Última migration | Chamada pelo app |
|---|---:|---|---|
| [`private.adjust_stock`](../../supabase/sql-functions/private/adjust_stock.sql) | 1 | `202611250275_store_staff_capabilities` | `app/actions/products.ts` |
| [`private.apply_store_product_import`](../../supabase/sql-functions/private/apply_store_product_import.sql) | 1 | `202611270443_store_api_product_write` | `app/loja/produtos/importar/actions.ts` |
| [`private.apply_store_product_import_for_unit`](../../supabase/sql-functions/private/apply_store_product_import_for_unit.sql) | 2 | `202611300527_store_import_services` | — |
| [`private.block_cellular_retail_sale`](../../supabase/sql-functions/private/block_cellular_retail_sale.sql) | 1 | `202612100544_cellular_imei_reservations` | — |
| [`private.block_reject_during_sale_cancellation`](../../supabase/sql-functions/private/block_reject_during_sale_cancellation.sql) | 1 | `202611220241_sale_cancellation_asaas_guard` | — |
| [`private.can_change_network_product_price`](../../supabase/sql-functions/private/can_change_network_product_price.sql) | 1 | `202611260413_store_network_catalog` | — |
| [`private.can_see_sale`](../../supabase/sql-functions/private/can_see_sale.sql) | 1 | `202611130184_audit_fixes` | — |
| [`private.cancel_contract_with_sale`](../../supabase/sql-functions/private/cancel_contract_with_sale.sql) | 1 | `202611010026_sale_contracts` | — |
| [`private.check_approved_customer_price`](../../supabase/sql-functions/private/check_approved_customer_price.sql) | 1 | `202611260332_customer_price_commission` | — |
| [`private.check_nfe_catalog_assignment`](../../supabase/sql-functions/private/check_nfe_catalog_assignment.sql) | 1 | `202611260445_store_nfe_catalog_import` | — |
| [`private.complete_sale`](../../supabase/sql-functions/private/complete_sale.sql) | — | — | `app/actions/applications.ts` |
| [`private.create_sale_contract`](../../supabase/sql-functions/private/create_sale_contract.sql) | 1 | `202611010026_sale_contracts` | — |
| [`private.customer_price_contract_supported`](../../supabase/sql-functions/private/customer_price_contract_supported.sql) | 1 | `202611260332_customer_price_commission` | — |
| [`private.customer_repurchase_units`](../../supabase/sql-functions/private/customer_repurchase_units.sql) | 1 | `202611260426_customer_repurchase_consent` | — |
| [`private.field_commission_payable_at`](../../supabase/sql-functions/private/field_commission_payable_at.sql) | 1 | `202611260298_field_commission_policy` | — |
| [`private.guard_imei_tracked_product`](../../supabase/sql-functions/private/guard_imei_tracked_product.sql) | 1 | `202612100544_cellular_imei_reservations` | — |
| [`private.guard_network_product_prices`](../../supabase/sql-functions/private/guard_network_product_prices.sql) | 1 | `202611260413_store_network_catalog` | — |
| [`private.guard_sale_cancellation`](../../supabase/sql-functions/private/guard_sale_cancellation.sql) | 2 | `202611120178_fix_sale_cancellation_guard` | — |
| [`private.guard_sale_delivery_contract`](../../supabase/sql-functions/private/guard_sale_delivery_contract.sql) | 1 | `202612220557_delivery_requires_accepted_contract` | — |
| [`private.guard_sale_delivery_update`](../../supabase/sql-functions/private/guard_sale_delivery_update.sql) | 1 | `202611230261_sale_delivery_evidence_guard` | — |
| [`private.module_export_before_aftersale_deadlines`](../../supabase/sql-functions/private/module_export_before_aftersale_deadlines.sql) | — | — | — |
| [`private.nfe_catalog_item`](../../supabase/sql-functions/private/nfe_catalog_item.sql) | 1 | `202611260445_store_nfe_catalog_import` | — |
| [`private.notify_contract_accepted`](../../supabase/sql-functions/private/notify_contract_accepted.sql) | 1 | `202611010037_sale_and_contract_notifications` | — |
| [`private.notify_sale_cancelled`](../../supabase/sql-functions/private/notify_sale_cancelled.sql) | 1 | `202611010024_notification_center` | — |
| [`private.notify_sale_completed`](../../supabase/sql-functions/private/notify_sale_completed.sql) | 1 | `202611010037_sale_and_contract_notifications` | — |
| [`private.plan_store_product_import`](../../supabase/sql-functions/private/plan_store_product_import.sql) | 2 | `202611300527_store_import_services` | — |
| [`private.preserve_sale_customer_price`](../../supabase/sql-functions/private/preserve_sale_customer_price.sql) | 1 | `202611260332_customer_price_commission` | — |
| [`private.product_event_duration`](../../supabase/sql-functions/private/product_event_duration.sql) | 1 | `202611270438_credit_product_events` | — |
| [`private.protect_accepted_contract`](../../supabase/sql-functions/private/protect_accepted_contract.sql) | 1 | `202611010026_sale_contracts` | — |
| [`private.record_contract_acceptance_product_event`](../../supabase/sql-functions/private/record_contract_acceptance_product_event.sql) | 1 | `202611270438_credit_product_events` | — |
| [`private.record_contract_link_product_event`](../../supabase/sql-functions/private/record_contract_link_product_event.sql) | 1 | `202611270438_credit_product_events` | — |
| [`private.record_data_export_before_catalog`](../../supabase/sql-functions/private/record_data_export_before_catalog.sql) | — | — | — |
| [`private.record_data_export_before_repurchase`](../../supabase/sql-functions/private/record_data_export_before_repurchase.sql) | — | — | — |
| [`private.record_import_product_events`](../../supabase/sql-functions/private/record_import_product_events.sql) | 2 | `202611270458_store_bulk_import` | — |
| [`private.record_sale_product_event`](../../supabase/sql-functions/private/record_sale_product_event.sql) | 1 | `202611270438_credit_product_events` | — |
| [`private.render_contract`](../../supabase/sql-functions/private/render_contract.sql) | 10 | `202612160546_credcompras_name` | — |
| [`private.repurchase_verified_whatsapp`](../../supabase/sql-functions/private/repurchase_verified_whatsapp.sql) | 1 | `202611260427_gate_repurchase_invitation` | — |
| [`private.request_sale_cancellation`](../../supabase/sql-functions/private/request_sale_cancellation.sql) | — | — | `app/actions/store-tools.ts` |
| [`private.require_sale_contract`](../../supabase/sql-functions/private/require_sale_contract.sql) | 1 | `202611160201_require_sale_contract` | — |
| [`private.resolve_product_draft_deadline`](../../supabase/sql-functions/private/resolve_product_draft_deadline.sql) | 1 | `202611270447_product_draft_abandonments` | — |
| [`private.reverse_stock_movement`](../../supabase/sql-functions/private/reverse_stock_movement.sql) | 1 | `202611280513_network_stock_transfers` | `app/actions/catalog-management.ts` |
| [`private.rotate_product_event_partitions`](../../supabase/sql-functions/private/rotate_product_event_partitions.sql) | 1 | `202611270437_product_events` | — |
| [`private.sale_cancel_blocker`](../../supabase/sql-functions/private/sale_cancel_blocker.sql) | 1 | `202611110160_cancelled_sale_charges` | `app/actions/cancellations.ts`, `app/actions/store-tools.ts`, `lib/operator/load-application.ts` +1 |
| [`private.sale_open_balance`](../../supabase/sql-functions/private/sale_open_balance.sql) | 1 | `202611290520_payment_receipt_coupon` | — |
| [`private.sales_cancel_field_commission`](../../supabase/sql-functions/private/sales_cancel_field_commission.sql) | 2 | `202611260298_field_commission_policy` | — |
| [`private.sales_field_commission`](../../supabase/sql-functions/private/sales_field_commission.sql) | 1 | `202611030059_field_team` | — |
| [`private.sales_stock_out`](../../supabase/sql-functions/private/sales_stock_out.sql) | 1 | `202611040067_products_inventory` | — |
| [`private.sales_stock_return`](../../supabase/sql-functions/private/sales_stock_return.sql) | 1 | `202611040067_products_inventory` | — |
| [`private.set_sale_commission`](../../supabase/sql-functions/private/set_sale_commission.sql) | 3 | `202611260332_customer_price_commission` | — |
| [`private.set_sale_entry_status`](../../supabase/sql-functions/private/set_sale_entry_status.sql) | 1 | `202610310006_bank_payments_and_payouts` | — |
| [`private.stage_store_product_import`](../../supabase/sql-functions/private/stage_store_product_import.sql) | 1 | `202611270443_store_api_product_write` | — |
| [`private.store_cash_register_balance`](../../supabase/sql-functions/private/store_cash_register_balance.sql) | 1 | `202611260409_store_cash_register` | — |
| [`private.store_cash_register_lock`](../../supabase/sql-functions/private/store_cash_register_lock.sql) | 1 | `202611260409_store_cash_register` | — |
| [`private.store_quotations_data`](../../supabase/sql-functions/private/store_quotations_data.sql) | 2 | `202611250275_store_staff_capabilities` | — |
| [`private.store_repurchase_unit`](../../supabase/sql-functions/private/store_repurchase_unit.sql) | 1 | `202611260424_store_repurchase_contacts` | — |
| [`private.store_sales_report_components`](../../supabase/sql-functions/private/store_sales_report_components.sql) | — | — | — |
| [`private.unit_sale_signature_visible`](../../supabase/sql-functions/private/unit_sale_signature_visible.sql) | 2 | `202611250275_store_staff_capabilities` | — |
| [`public.adjust_stock`](../../supabase/sql-functions/public/adjust_stock.sql) | 4 | `202612100544_cellular_imei_reservations` | `app/actions/products.ts` |
| [`public.adjust_store_product_prices`](../../supabase/sql-functions/public/adjust_store_product_prices.sql) | 1 | `202611260417_bulk_store_product_prices` | `app/actions/bulk-product-prices.ts` |
| [`public.apply_store_nfe_import`](../../supabase/sql-functions/public/apply_store_nfe_import.sql) | 1 | `202611260445_store_nfe_catalog_import` | `app/loja/produtos/importar/nfe/actions.ts` |
| [`public.apply_store_product_import`](../../supabase/sql-functions/public/apply_store_product_import.sql) | 3 | `202611270458_store_bulk_import` | `app/loja/produtos/importar/actions.ts` |
| [`public.cancel_sale`](../../supabase/sql-functions/public/cancel_sale.sql) | 3 | `202611220242_sale_cancellation_finance_permission` | `app/actions/cancellations.ts` |
| [`public.capture_product_draft_abandonments`](../../supabase/sql-functions/public/capture_product_draft_abandonments.sql) | 1 | `202611270447_product_draft_abandonments` | `app/api/cron/retencao/route.ts` |
| [`public.case_followup_aftersales`](../../supabase/sql-functions/public/case_followup_aftersales.sql) | 1 | `202611090132_case_followup` | `app/operador/pos-venda/page.tsx` |
| [`public.claim_contract_deliveries`](../../supabase/sql-functions/public/claim_contract_deliveries.sql) | 2 | `202611260323_automatic_collection_hours` | `app/api/cron/notificacoes/route.ts` |
| [`public.claim_contract_pdf`](../../supabase/sql-functions/public/claim_contract_pdf.sql) | 1 | `202611260310_contract_pdf_claim` | `lib/contracts/pdf.ts` |
| [`public.claim_contract_reminders`](../../supabase/sql-functions/public/claim_contract_reminders.sql) | 2 | `202611060124_delivery_completion` | — |
| [`public.claim_manual_contract_delivery`](../../supabase/sql-functions/public/claim_manual_contract_delivery.sql) | 1 | `202611060124_delivery_completion` | `app/actions/wave3.ts` |
| [`public.claim_sale_link_delivery`](../../supabase/sql-functions/public/claim_sale_link_delivery.sql) | 1 | `202611260353_sale_link_delivery_idempotency` | `lib/messages/welcome.ts` |
| [`public.complete_sale`](../../supabase/sql-functions/public/complete_sale.sql) | 6 | `202611250275_store_staff_capabilities` | `app/actions/applications.ts` |
| [`public.customer_accept_contract`](../../supabase/sql-functions/public/customer_accept_contract.sql) | 1 | `202611010038_customer_app` | — |
| [`public.customer_accept_contract_with_evidence`](../../supabase/sql-functions/public/customer_accept_contract_with_evidence.sql) | 4 | `202611260351_contract_identity_context` | `app/api/cliente/aceite/route.ts` |
| [`public.customer_contract`](../../supabase/sql-functions/public/customer_contract.sql) | 5 | `202611260332_customer_price_commission` | `app/api/cliente/aceite/route.ts` |
| [`public.customer_contract_face_capture_info`](../../supabase/sql-functions/public/customer_contract_face_capture_info.sql) | 2 | `202612220553_contract_identity_status_visibility` | `app/api/cliente/aceite/identidade/route.ts` |
| [`public.decide_sale_cancellation`](../../supabase/sql-functions/public/decide_sale_cancellation.sql) | 1 | `202611010040_store_panel_features` | `app/actions/store-tools.ts` |
| [`public.get_field_commission_policy`](../../supabase/sql-functions/public/get_field_commission_policy.sql) | 1 | `202611260298_field_commission_policy` | `app/operador/configuracoes/comissoes-rua/page.tsx` |
| [`public.get_store_nfe_margin_default`](../../supabase/sql-functions/public/get_store_nfe_margin_default.sql) | 1 | `202611260446_store_nfe_margin_default` | `app/loja/produtos/importar/nfe/page.tsx` |
| [`public.import_store_api_products`](../../supabase/sql-functions/public/import_store_api_products.sql) | 2 | `202611270444_store_api_customer_write` | `lib/store/api-write.ts` |
| [`public.maintain_product_event_partitions`](../../supabase/sql-functions/public/maintain_product_event_partitions.sql) | 1 | `202611270437_product_events` | `app/api/cron/retencao/route.ts` |
| [`public.manage_catalog_product`](../../supabase/sql-functions/public/manage_catalog_product.sql) | 2 | `202611250275_store_staff_capabilities` | `app/actions/catalog-management.ts` |
| [`public.operator_product_usage`](../../supabase/sql-functions/public/operator_product_usage.sql) | 1 | `202611270439_operator_product_usage` | `lib/operator/product-usage.ts` |
| [`public.operator_sales_monthly_totals`](../../supabase/sql-functions/public/operator_sales_monthly_totals.sql) | 1 | `202611270461_operator_sales_monthly_totals` | `app/operador/vendas/page.tsx` |
| [`public.operator_sales_page`](../../supabase/sql-functions/public/operator_sales_page.sql) | 2 | `202611270452_operator_sales_cpf_boundary` | `lib/queries/sales.ts` |
| [`public.pay_field_commissions`](../../supabase/sql-functions/public/pay_field_commissions.sql) | 3 | `202611260298_field_commission_policy` | — |
| [`public.pay_field_commissions_with_reference`](../../supabase/sql-functions/public/pay_field_commissions_with_reference.sql) | 1 | `202611280508_store_operational_payment_records` | `app/actions/field.ts` |
| [`public.portal_accept_contract`](../../supabase/sql-functions/public/portal_accept_contract.sql) | 2 | `202611160198_contract_consent_confirmation` | — |
| [`public.portal_accept_contract_with_evidence`](../../supabase/sql-functions/public/portal_accept_contract_with_evidence.sql) | 2 | `202611250272_company_contracts` | — |
| [`public.portal_contract`](../../supabase/sql-functions/public/portal_contract.sql) | 4 | `202611260352_contract_identity_review` | `app/api/contratos/aceite/route.ts`, `app/c/[token]/contrato/route.ts` |
| [`public.public_store_products`](../../supabase/sql-functions/public/public_store_products.sql) | 2 | `202611040067_products_inventory` | — |
| [`public.publish_store_network_catalog`](../../supabase/sql-functions/public/publish_store_network_catalog.sql) | 1 | `202611260413_store_network_catalog` | `app/actions/network-catalog.ts` |
| [`public.read_store_api_product`](../../supabase/sql-functions/public/read_store_api_product.sql) | 2 | `202611270442_store_api_resource_reads` | `app/api/v1/produtos/route.ts` |
| [`public.record_customer_contract_face_result`](../../supabase/sql-functions/public/record_customer_contract_face_result.sql) | 1 | `202612110545_customer_contract_face_capture` | `lib/identity/customer-contract-face-review.ts` |
| [`public.record_sale_links_sent`](../../supabase/sql-functions/public/record_sale_links_sent.sql) | 2 | `202611250275_store_staff_capabilities` | `app/actions/ux-wave.ts` |
| [`public.regenerate_sale_contract`](../../supabase/sql-functions/public/regenerate_sale_contract.sql) | 2 | `202611120183_regenerate_pending_contract` | `app/actions/contracts.ts` |
| [`public.release_contract_pdf`](../../supabase/sql-functions/public/release_contract_pdf.sql) | 1 | `202611260310_contract_pdf_claim` | `lib/contracts/pdf.ts` |
| [`public.release_sale_cancellation`](../../supabase/sql-functions/public/release_sale_cancellation.sql) | 1 | `202611220241_sale_cancellation_asaas_guard` | `lib/bank/sale-cancellation.ts` |
| [`public.request_sale_cancellation`](../../supabase/sql-functions/public/request_sale_cancellation.sql) | 3 | `202611250275_store_staff_capabilities` | `app/actions/store-tools.ts` |
| [`public.reserve_sale_cancellation`](../../supabase/sql-functions/public/reserve_sale_cancellation.sql) | 1 | `202611220241_sale_cancellation_asaas_guard` | `lib/bank/sale-cancellation.ts` |
| [`public.resolve_field_commission_cancellation`](../../supabase/sql-functions/public/resolve_field_commission_cancellation.sql) | 1 | `202611260298_field_commission_policy` | `app/actions/field.ts` |
| [`public.reverse_manual_commission_mark`](../../supabase/sql-functions/public/reverse_manual_commission_mark.sql) | 2 | `202611260298_field_commission_policy` | — |
| [`public.reverse_stock_movement`](../../supabase/sql-functions/public/reverse_stock_movement.sql) | 4 | `202612100544_cellular_imei_reservations` | `app/actions/catalog-management.ts` |
| [`public.sale_cancel_blocker`](../../supabase/sql-functions/public/sale_cancel_blocker.sql) | 1 | `202611110160_cancelled_sale_charges` | `app/actions/cancellations.ts`, `app/actions/store-tools.ts`, `lib/operator/load-application.ts` +1 |
| [`public.sales_cohort_report`](../../supabase/sql-functions/public/sales_cohort_report.sql) | 1 | `202611040084_operator_wave` | `app/operador/relatorios/page.tsx` |
| [`public.sales_since_summary`](../../supabase/sql-functions/public/sales_since_summary.sql) | 2 | `202611250275_store_staff_capabilities` | `app/loja/tv/page.tsx`, `app/operador/indicadores/page.tsx`, `app/operador/tv/page.tsx` |
| [`public.save_contract_template`](../../supabase/sql-functions/public/save_contract_template.sql) | 3 | `202611260339_validate_customer_contract_template` | `app/actions/contracts.ts` |
| [`public.save_store_product`](../../supabase/sql-functions/public/save_store_product.sql) | 3 | `202612100544_cellular_imei_reservations` | `app/actions/products.ts` |
| [`public.set_field_commission_policy`](../../supabase/sql-functions/public/set_field_commission_policy.sql) | 1 | `202611260298_field_commission_policy` | `app/actions/field.ts` |
| [`public.set_store_commission_in_price`](../../supabase/sql-functions/public/set_store_commission_in_price.sql) | 1 | `202611290519_store_commission_in_price_toggle` | `app/actions/compliance.ts` |
| [`public.set_store_nfe_margin_default`](../../supabase/sql-functions/public/set_store_nfe_margin_default.sql) | 1 | `202611260446_store_nfe_margin_default` | `app/loja/produtos/importar/nfe/actions.ts` |
| [`public.store_add_aftersale_event`](../../supabase/sql-functions/public/store_add_aftersale_event.sql) | 3 | `202611250275_store_staff_capabilities` | `app/actions/store-modules.ts` |
| [`public.store_aftersales_page`](../../supabase/sql-functions/public/store_aftersales_page.sql) | 4 | `202611260423_store_aftersale_deadlines` | `app/loja/pos-venda/page.tsx` |
| [`public.store_cash_register`](../../supabase/sql-functions/public/store_cash_register.sql) | 1 | `202611260409_store_cash_register` | `lib/store/cash-register.ts` |
| [`public.store_cash_register_record`](../../supabase/sql-functions/public/store_cash_register_record.sql) | 1 | `202611260409_store_cash_register` | `app/actions/cash-register.ts` |
| [`public.store_catalog_page`](../../supabase/sql-functions/public/store_catalog_page.sql) | 1 | `202611280486_store_catalog_paging` | `app/loja/produtos/page.tsx` |
| [`public.store_close_quotation`](../../supabase/sql-functions/public/store_close_quotation.sql) | 2 | `202611250275_store_staff_capabilities` | `app/actions/store-modules.ts` |
| [`public.store_commission_in_price_available`](../../supabase/sql-functions/public/store_commission_in_price_available.sql) | 1 | `202611260332_customer_price_commission` | `app/actions/applications.ts`, `app/loja/solicitacoes/nova/page.tsx` |
| [`public.store_commission_in_price_enabled`](../../supabase/sql-functions/public/store_commission_in_price_enabled.sql) | 1 | `202611290519_store_commission_in_price_toggle` | `app/operador/lojas/[id]/store-view.tsx` |
| [`public.store_convert_quotation`](../../supabase/sql-functions/public/store_convert_quotation.sql) | 2 | `202611250275_store_staff_capabilities` | `app/actions/store-modules.ts` |
| [`public.store_counter_accept_contract`](../../supabase/sql-functions/public/store_counter_accept_contract.sql) | 3 | `202611250275_store_staff_capabilities` | — |
| [`public.store_counter_accept_contract_with_evidence`](../../supabase/sql-functions/public/store_counter_accept_contract_with_evidence.sql) | 3 | `202611250275_store_staff_capabilities` | `app/actions/store-tools.ts` |
| [`public.store_create_retail_aftersale_case`](../../supabase/sql-functions/public/store_create_retail_aftersale_case.sql) | 2 | `202611250275_store_staff_capabilities` | `app/actions/retail-sales.ts` |
| [`public.store_create_retail_sale`](../../supabase/sql-functions/public/store_create_retail_sale.sql) | 2 | `202611250275_store_staff_capabilities` | `app/actions/retail-sales.ts` |
| [`public.store_mark_repurchase_contacted`](../../supabase/sql-functions/public/store_mark_repurchase_contacted.sql) | 1 | `202611260424_store_repurchase_contacts` | `app/loja/recompra/actions.ts` |
| [`public.store_network_stock`](../../supabase/sql-functions/public/store_network_stock.sql) | 1 | `202611280513_network_stock_transfers` | `app/unidades/estoque/page.tsx` |
| [`public.store_quotations_export`](../../supabase/sql-functions/public/store_quotations_export.sql) | 2 | `202611250275_store_staff_capabilities` | — |
| [`public.store_quotations_page`](../../supabase/sql-functions/public/store_quotations_page.sql) | 2 | `202611090140_module_exports` | `app/loja/orcamentos/page.tsx` |
| [`public.store_repurchase_candidates`](../../supabase/sql-functions/public/store_repurchase_candidates.sql) | 2 | `202611250275_store_staff_capabilities` | `app/api/loja/home-insights/route.ts` |
| [`public.store_repurchase_invitation`](../../supabase/sql-functions/public/store_repurchase_invitation.sql) | 1 | `202611260427_gate_repurchase_invitation` | `app/loja/recompra/actions.ts` |
| [`public.store_repurchase_invitation_available`](../../supabase/sql-functions/public/store_repurchase_invitation_available.sql) | 1 | `202611270467_store_repurchase_invitation_available` | — |
| [`public.store_repurchase_list`](../../supabase/sql-functions/public/store_repurchase_list.sql) | 2 | `202611260427_gate_repurchase_invitation` | `app/loja/recompra/exportar/route.ts`, `app/loja/recompra/page.tsx` |
| [`public.store_retail_catalog`](../../supabase/sql-functions/public/store_retail_catalog.sql) | 1 | `202611280487_store_retail_catalog` | `app/loja/vendas-pagas/catalogo/route.ts` |
| [`public.store_sales_report`](../../supabase/sql-functions/public/store_sales_report.sql) | 2 | `202611260452_store_sales_result` | `lib/store/sales-report.ts` |
| [`public.store_save_quotation`](../../supabase/sql-functions/public/store_save_quotation.sql) | 2 | `202611250275_store_staff_capabilities` | `app/actions/store-modules.ts` |
| [`public.store_update_retail_aftersale_case`](../../supabase/sql-functions/public/store_update_retail_aftersale_case.sql) | 2 | `202611250275_store_staff_capabilities` | `app/actions/retail-sales.ts` |
| [`public.submit_customer_contract_face_capture`](../../supabase/sql-functions/public/submit_customer_contract_face_capture.sql) | 2 | `202612220553_contract_identity_status_visibility` | `app/api/cliente/aceite/identidade/route.ts` |
| [`public.withdraw_sale_cancellation_request`](../../supabase/sql-functions/public/withdraw_sale_cancellation_request.sql) | 2 | `202611250275_store_staff_capabilities` | `app/actions/store-edits.ts` |

## Clientes e atendimento

| Função | Versões | Última migration | Chamada pelo app |
|---|---:|---|---|
| [`private.announcement_targets_store`](../../supabase/sql-functions/private/announcement_targets_store.sql) | 1 | `202611010041_operator_panel_features` | — |
| [`private.apply_store_customer_import`](../../supabase/sql-functions/private/apply_store_customer_import.sql) | — | — | `app/loja/clientes/importar/actions.ts` |
| [`private.apply_store_customer_import_for_unit`](../../supabase/sql-functions/private/apply_store_customer_import_for_unit.sql) | 1 | `202611270444_store_api_customer_write` | — |
| [`private.contact_change_summary`](../../supabase/sql-functions/private/contact_change_summary.sql) | 1 | `202611060125_customer_contact_verification` | — |
| [`private.contact_channel_blocked`](../../supabase/sql-functions/private/contact_channel_blocked.sql) | 1 | `202611260355_collection_contact_preferences` | — |
| [`private.copy_notifications_to_unit_links`](../../supabase/sql-functions/private/copy_notifications_to_unit_links.sql) | 2 | `202611280511_review_followups` | — |
| [`private.create_bound_customer_request`](../../supabase/sql-functions/private/create_bound_customer_request.sql) | 1 | `202611260376_evolution_collection_replies` | — |
| [`private.crm_can_customer`](../../supabase/sql-functions/private/crm_can_customer.sql) | 1 | `202611060119_crm_management_actions` | — |
| [`private.crm_contact_locked`](../../supabase/sql-functions/private/crm_contact_locked.sql) | 2 | `202611060125_customer_contact_verification` | — |
| [`private.customer_code_daily_locked`](../../supabase/sql-functions/private/customer_code_daily_locked.sql) | 1 | `202611260308_customer_daily_code_attempts` | — |
| [`private.customer_data_export`](../../supabase/sql-functions/private/customer_data_export.sql) | — | — | `app/operador/lgpd/exportar/route.ts` |
| [`private.customer_self_export`](../../supabase/sql-functions/private/customer_self_export.sql) | — | — | — |
| [`private.customer_timeline_events`](../../supabase/sql-functions/private/customer_timeline_events.sql) | 1 | `202611090143_customer_timeline_read` | — |
| [`private.evolution_br_number`](../../supabase/sql-functions/private/evolution_br_number.sql) | 1 | `202611260376_evolution_collection_replies` | — |
| [`private.is_legacy_customer_import_email`](../../supabase/sql-functions/private/is_legacy_customer_import_email.sql) | 1 | `202611260440_optional_customer_email` | — |
| [`private.keep_unit_request_origin`](../../supabase/sql-functions/private/keep_unit_request_origin.sql) | 2 | `202611260412_matrix_branch_requests` | — |
| [`private.log_support_ticket_changes`](../../supabase/sql-functions/private/log_support_ticket_changes.sql) | 1 | `202611250264_support_center` | — |
| [`private.manage_customer_registration`](../../supabase/sql-functions/private/manage_customer_registration.sql) | — | — | `app/actions/customer-management.ts` |
| [`private.operator_function_safe_support_text`](../../supabase/sql-functions/private/operator_function_safe_support_text.sql) | 1 | `202611260464_scoped_operator_workspaces` | — |
| [`private.plan_store_company_contact_import`](../../supabase/sql-functions/private/plan_store_company_contact_import.sql) | 1 | `202612040535_store_company_contacts` | — |
| [`private.plan_store_customer_import_for_actor`](../../supabase/sql-functions/private/plan_store_customer_import_for_actor.sql) | 1 | `202611270444_store_api_customer_write` | — |
| [`private.plan_store_customer_import_with_note_for_actor`](../../supabase/sql-functions/private/plan_store_customer_import_with_note_for_actor.sql) | 1 | `202611270444_store_api_customer_write` | — |
| [`private.purge_customer_notices`](../../supabase/sql-functions/private/purge_customer_notices.sql) | 1 | `202611040097_ux_customer` | — |
| [`private.queue_referral_notice`](../../supabase/sql-functions/private/queue_referral_notice.sql) | 1 | `202611040097_ux_customer` | — |
| [`private.queue_store_terms_change_notice`](../../supabase/sql-functions/private/queue_store_terms_change_notice.sql) | 1 | `202611260364_store_terms_notice_delivery` | — |
| [`private.record_customer_request_change`](../../supabase/sql-functions/private/record_customer_request_change.sql) | 1 | `202611060122_customer_organization_actions` | — |
| [`private.request_financial_settings`](../../supabase/sql-functions/private/request_financial_settings.sql) | 2 | `202611290522_dual_settings_supersede` | — |
| [`private.request_platform_tariff_release`](../../supabase/sql-functions/private/request_platform_tariff_release.sql) | 1 | `202611260380_platform_tariff_vigency` | — |
| [`private.request_revert_platform_settings_before_tariff_vigency`](../../supabase/sql-functions/private/request_revert_platform_settings_before_tariff_vigency.sql) | — | — | — |
| [`private.requested_store_id`](../../supabase/sql-functions/private/requested_store_id.sql) | 1 | `202611130186_multiple_units` | — |
| [`private.save_customer_registration`](../../supabase/sql-functions/private/save_customer_registration.sql) | 4 | `202611280495_validate_changed_customer_email` | `app/actions/customer-management.ts` |
| [`private.serialize_customer_link_creation`](../../supabase/sql-functions/private/serialize_customer_link_creation.sql) | 1 | `202611060125_customer_contact_verification` | — |
| [`private.stage_store_customer_import`](../../supabase/sql-functions/private/stage_store_customer_import.sql) | 1 | `202611270444_store_api_customer_write` | — |
| [`private.store_notice_channel_supported`](../../supabase/sql-functions/private/store_notice_channel_supported.sql) | 1 | `202611260425_store_notification_preferences` | — |
| [`private.store_support_ticket_visible`](../../supabase/sql-functions/private/store_support_ticket_visible.sql) | 1 | `202611250275_store_staff_capabilities` | — |
| [`private.store_terms_change_notice_days`](../../supabase/sql-functions/private/store_terms_change_notice_days.sql) | 1 | `202611260360_store_terms_release_sources` | — |
| [`private.support_response_due`](../../supabase/sql-functions/private/support_response_due.sql) | 1 | `202611260392_support_response_deadlines` | — |
| [`private.track_support_response_wait`](../../supabase/sql-functions/private/track_support_response_wait.sql) | 1 | `202611260392_support_response_deadlines` | — |
| [`private.update_customer_reference`](../../supabase/sql-functions/private/update_customer_reference.sql) | — | — | `app/actions/customer-management.ts` |
| [`private.usable_customer_email`](../../supabase/sql-functions/private/usable_customer_email.sql) | 1 | `202611260440_optional_customer_email` | — |
| [`public.answer_customer_request`](../../supabase/sql-functions/public/answer_customer_request.sql) | 3 | `202611280500_restrict_customer_request_columns` | `app/actions/customer-requests.ts` |
| [`public.apply_store_company_contact_import`](../../supabase/sql-functions/public/apply_store_company_contact_import.sql) | 1 | `202612040535_store_company_contacts` | `app/loja/clientes/empresas/actions.ts` |
| [`public.apply_store_customer_import`](../../supabase/sql-functions/public/apply_store_customer_import.sql) | 4 | `202611270458_store_bulk_import` | `app/loja/clientes/importar/actions.ts` |
| [`public.archive_network_notice`](../../supabase/sql-functions/public/archive_network_notice.sql) | 1 | `202611280514_network_notices` | `app/actions/network-notices.ts` |
| [`public.cancel_store_announcement`](../../supabase/sql-functions/public/cancel_store_announcement.sql) | 2 | `202611280489_operator_announcement_page` | `app/actions/operator-edits.ts` |
| [`public.claim_customer_notices`](../../supabase/sql-functions/public/claim_customer_notices.sql) | 2 | `202611210224_notification_queue_reliability` | `lib/customer/notices.ts` |
| [`public.claim_due_notification_jobs`](../../supabase/sql-functions/public/claim_due_notification_jobs.sql) | 10 | `202611280506_collection_live_payment_links` | `app/api/cron/notificacoes/route.ts` |
| [`public.claim_push_due_reminder_jobs`](../../supabase/sql-functions/public/claim_push_due_reminder_jobs.sql) | 2 | `202611260375_automatic_collection_calendar` | `lib/push/send.ts` |
| [`public.claim_push_due_reminders`](../../supabase/sql-functions/public/claim_push_due_reminders.sql) | 3 | `202611260375_automatic_collection_calendar` | — |
| [`public.claim_store_terms_change_notice`](../../supabase/sql-functions/public/claim_store_terms_change_notice.sql) | 1 | `202611260364_store_terms_notice_delivery` | `lib/contracts/store-terms-change-notice.ts` |
| [`public.close_support_ticket`](../../supabase/sql-functions/public/close_support_ticket.sql) | 2 | `202611250275_store_staff_capabilities` | `app/actions/operations.ts` |
| [`public.complete_store_incomplete_customer`](../../supabase/sql-functions/public/complete_store_incomplete_customer.sql) | 1 | `202612080540_store_incomplete_customers` | `app/loja/clientes/incompletos/actions.ts` |
| [`public.confirm_customer_registration`](../../supabase/sql-functions/public/confirm_customer_registration.sql) | 2 | `202611260284_customer_registration_documents` | `app/api/cliente/cadastro/route.ts` |
| [`public.confirm_customer_verification`](../../supabase/sql-functions/public/confirm_customer_verification.sql) | 1 | `202611010033_requested_docs_receipts_upload_verify` | `app/actions/flow.ts` |
| [`public.create_announcement`](../../supabase/sql-functions/public/create_announcement.sql) | 2 | `202611220233_operator_store_role_boundaries` | — |
| [`public.create_network_notice`](../../supabase/sql-functions/public/create_network_notice.sql) | 1 | `202611280514_network_notices` | `app/actions/network-notices.ts` |
| [`public.create_scheduled_announcement`](../../supabase/sql-functions/public/create_scheduled_announcement.sql) | 2 | `202611220233_operator_store_role_boundaries` | `app/actions/operator-tools.ts` |
| [`public.customer_activity_preferences`](../../supabase/sql-functions/public/customer_activity_preferences.sql) | 2 | `202611090143_customer_timeline_read` | — |
| [`public.customer_announcements_list`](../../supabase/sql-functions/public/customer_announcements_list.sql) | 1 | `202611010049_wave5_improvements` | — |
| [`public.customer_cancel_interest`](../../supabase/sql-functions/public/customer_cancel_interest.sql) | 1 | `202611090130_store_modules` | — |
| [`public.customer_contact_info`](../../supabase/sql-functions/public/customer_contact_info.sql) | 1 | `202611060125_customer_contact_verification` | — |
| [`public.customer_contact_locked`](../../supabase/sql-functions/public/customer_contact_locked.sql) | 1 | `202611060119_crm_management_actions` | `app/loja/clientes/[id]/editar/page.tsx`, `app/operador/clientes/[id]/editar/page.tsx` |
| [`public.customer_contact_prefs`](../../supabase/sql-functions/public/customer_contact_prefs.sql) | 1 | `202611010049_wave5_improvements` | — |
| [`public.customer_contact_recovery_info`](../../supabase/sql-functions/public/customer_contact_recovery_info.sql) | 1 | `202611060125_customer_contact_verification` | — |
| [`public.customer_create_request`](../../supabase/sql-functions/public/customer_create_request.sql) | 5 | `202611260376_evolution_collection_replies` | — |
| [`public.customer_data_export`](../../supabase/sql-functions/public/customer_data_export.sql) | 3 | `202611260370_operator_export_permissions` | `app/operador/lgpd/exportar/route.ts` |
| [`public.customer_interest_stores`](../../supabase/sql-functions/public/customer_interest_stores.sql) | 1 | `202611090130_store_modules` | — |
| [`public.customer_interests_list`](../../supabase/sql-functions/public/customer_interests_list.sql) | 1 | `202611090130_store_modules` | — |
| [`public.customer_interests_page`](../../supabase/sql-functions/public/customer_interests_page.sql) | 1 | `202611090134_commercial_reporting` | — |
| [`public.customer_latest_request`](../../supabase/sql-functions/public/customer_latest_request.sql) | 1 | `202611010046_wave3_improvements` | — |
| [`public.customer_logout`](../../supabase/sql-functions/public/customer_logout.sql) | 1 | `202611010038_customer_app` | — |
| [`public.customer_logout_others`](../../supabase/sql-functions/public/customer_logout_others.sql) | 1 | `202611010044_wave2_improvements` | — |
| [`public.customer_manage_activity`](../../supabase/sql-functions/public/customer_manage_activity.sql) | 1 | `202611060122_customer_organization_actions` | — |
| [`public.customer_manage_request`](../../supabase/sql-functions/public/customer_manage_request.sql) | 1 | `202611060122_customer_organization_actions` | — |
| [`public.customer_notices_list`](../../supabase/sql-functions/public/customer_notices_list.sql) | 1 | `202611040097_ux_customer` | — |
| [`public.customer_overview`](../../supabase/sql-functions/public/customer_overview.sql) | 8 | `202611220243_installment_contract_consent_payments` | — |
| [`public.customer_passkey_add`](../../supabase/sql-functions/public/customer_passkey_add.sql) | 1 | `202611010051_profiles_branches_passkeys` | — |
| [`public.customer_passkey_begin`](../../supabase/sql-functions/public/customer_passkey_begin.sql) | 1 | `202611010051_profiles_branches_passkeys` | — |
| [`public.customer_passkey_remove`](../../supabase/sql-functions/public/customer_passkey_remove.sql) | 1 | `202611010051_profiles_branches_passkeys` | — |
| [`public.customer_passkeys_list`](../../supabase/sql-functions/public/customer_passkeys_list.sql) | 1 | `202611010051_profiles_branches_passkeys` | — |
| [`public.customer_purchase_extras`](../../supabase/sql-functions/public/customer_purchase_extras.sql) | 1 | `202611010046_wave3_improvements` | — |
| [`public.customer_push_prefs`](../../supabase/sql-functions/public/customer_push_prefs.sql) | 1 | `202611050118_customer_push_preferences` | — |
| [`public.customer_push_subscribe`](../../supabase/sql-functions/public/customer_push_subscribe.sql) | 1 | `202611040076_push_subscriptions` | — |
| [`public.customer_push_unsubscribe`](../../supabase/sql-functions/public/customer_push_unsubscribe.sql) | 1 | `202611040076_push_subscriptions` | — |
| [`public.customer_rate_purchase`](../../supabase/sql-functions/public/customer_rate_purchase.sql) | 1 | `202611010044_wave2_improvements` | — |
| [`public.customer_referrals`](../../supabase/sql-functions/public/customer_referrals.sql) | 1 | `202611040079_customer_referrals` | — |
| [`public.customer_request_details`](../../supabase/sql-functions/public/customer_request_details.sql) | 2 | `202611060127_document_retention` | — |
| [`public.customer_request_feedback`](../../supabase/sql-functions/public/customer_request_feedback.sql) | 2 | `202611060122_customer_organization_actions` | — |
| [`public.customer_request_history_pages`](../../supabase/sql-functions/public/customer_request_history_pages.sql) | 1 | `202611060126_support_pagination` | `app/operador/atendimentos/requests-view.tsx` |
| [`public.customer_request_inbox_page`](../../supabase/sql-functions/public/customer_request_inbox_page.sql) | 2 | `202611280500_restrict_customer_request_columns` | — |
| [`public.customer_save_interest`](../../supabase/sql-functions/public/customer_save_interest.sql) | 1 | `202611090130_store_modules` | — |
| [`public.customer_self_export`](../../supabase/sql-functions/public/customer_self_export.sql) | 4 | `202611260426_customer_repurchase_consent` | — |
| [`public.customer_set_contact_pref`](../../supabase/sql-functions/public/customer_set_contact_pref.sql) | 2 | `202611260355_collection_contact_preferences` | — |
| [`public.customer_set_push_pref`](../../supabase/sql-functions/public/customer_set_push_pref.sql) | 1 | `202611050118_customer_push_preferences` | — |
| [`public.customer_timeline_inbox`](../../supabase/sql-functions/public/customer_timeline_inbox.sql) | 1 | `202611090143_customer_timeline_read` | — |
| [`public.customer_timeline_page`](../../supabase/sql-functions/public/customer_timeline_page.sql) | 2 | `202611090143_customer_timeline_read` | — |
| [`public.customer_timeline_read`](../../supabase/sql-functions/public/customer_timeline_read.sql) | 1 | `202611090143_customer_timeline_read` | — |
| [`public.dismiss_similar_customers`](../../supabase/sql-functions/public/dismiss_similar_customers.sql) | 1 | `202611120172_sales_customers_module` | `app/actions/sales-customers.ts` |
| [`public.duplicate_admin_announcement`](../../supabase/sql-functions/public/duplicate_admin_announcement.sql) | 2 | `202611280489_operator_announcement_page` | `app/actions/admin-management.ts` |
| [`public.edit_customer_announcement`](../../supabase/sql-functions/public/edit_customer_announcement.sql) | 1 | `202611060121_admin_management_actions` | `app/actions/admin-management.ts` |
| [`public.edit_store_announcement`](../../supabase/sql-functions/public/edit_store_announcement.sql) | 2 | `202611280489_operator_announcement_page` | `app/actions/admin-management.ts` |
| [`public.end_customer_registration`](../../supabase/sql-functions/public/end_customer_registration.sql) | 1 | `202611260283_customer_registration` | — |
| [`public.expired_portal_store_contact`](../../supabase/sql-functions/public/expired_portal_store_contact.sql) | 1 | `202611260377_expired_portal_store_contact` | — |
| [`public.field_log_contact`](../../supabase/sql-functions/public/field_log_contact.sql) | 1 | `202611090131_customer_field_modules` | `app/actions/customer-field-modules.ts` |
| [`public.finish_customer_contact_change`](../../supabase/sql-functions/public/finish_customer_contact_change.sql) | 1 | `202611060125_customer_contact_verification` | `app/actions/customer-contacts.ts` |
| [`public.finish_customer_notice_delivery`](../../supabase/sql-functions/public/finish_customer_notice_delivery.sql) | 1 | `202611210224_notification_queue_reliability` | `lib/customer/notices.ts` |
| [`public.finish_notification_job`](../../supabase/sql-functions/public/finish_notification_job.sql) | 1 | `202610310001_initial` | `app/api/cron/notificacoes/route.ts` |
| [`public.finish_push_due_reminder`](../../supabase/sql-functions/public/finish_push_due_reminder.sql) | 1 | `202611210224_notification_queue_reliability` | `lib/push/send.ts` |
| [`public.finish_store_terms_change_notice`](../../supabase/sql-functions/public/finish_store_terms_change_notice.sql) | 1 | `202611260364_store_terms_notice_delivery` | `lib/contracts/store-terms-change-notice.ts` |
| [`public.get_whatsapp_sender_config`](../../supabase/sql-functions/public/get_whatsapp_sender_config.sql) | 1 | `202612040536_remove_whatsapp_sender` | `lib/whatsapp/evolution.ts` |
| [`public.import_store_api_customers`](../../supabase/sql-functions/public/import_store_api_customers.sql) | 1 | `202611270444_store_api_customer_write` | `lib/store/api-write.ts` |
| [`public.manage_customer_registration`](../../supabase/sql-functions/public/manage_customer_registration.sql) | 3 | `202611250275_store_staff_capabilities` | `app/actions/customer-management.ts` |
| [`public.manage_customer_request`](../../supabase/sql-functions/public/manage_customer_request.sql) | 1 | `202611060122_customer_organization_actions` | `app/actions/request-management.ts` |
| [`public.manage_own_notifications`](../../supabase/sql-functions/public/manage_own_notifications.sql) | 1 | `202611060122_customer_organization_actions` | `app/actions/personal-organization.ts` |
| [`public.manage_scheduled_notification`](../../supabase/sql-functions/public/manage_scheduled_notification.sql) | 1 | `202611060120_financial_management_actions` | — |
| [`public.manage_support_case`](../../supabase/sql-functions/public/manage_support_case.sql) | 3 | `202611260392_support_response_deadlines` | `app/actions/operations.ts` |
| [`public.mark_announcement_read`](../../supabase/sql-functions/public/mark_announcement_read.sql) | 1 | `202611010041_operator_panel_features` | `app/actions/operator-tools.ts`, `app/actions/store-announcements.ts` |
| [`public.mark_customer_contact_delivery`](../../supabase/sql-functions/public/mark_customer_contact_delivery.sql) | 1 | `202611060125_customer_contact_verification` | `app/actions/customer-contacts.ts` |
| [`public.mark_network_notice_read`](../../supabase/sql-functions/public/mark_network_notice_read.sql) | 1 | `202611280514_network_notices` | `app/actions/network-notices.ts` |
| [`public.my_unit_requests`](../../supabase/sql-functions/public/my_unit_requests.sql) | 1 | `202611130186_multiple_units` | `app/unidades/page.tsx` |
| [`public.network_notices_overview`](../../supabase/sql-functions/public/network_notices_overview.sql) | 1 | `202611280514_network_notices` | `app/unidades/recados/page.tsx` |
| [`public.network_unit_contacts`](../../supabase/sql-functions/public/network_unit_contacts.sql) | 1 | `202611300534_network_unit_contacts` | `app/unidades/dados/page.tsx` |
| [`public.notify_scheduled_announcements`](../../supabase/sql-functions/public/notify_scheduled_announcements.sql) | 1 | `202611010044_wave2_improvements` | `app/api/cron/notificacoes/route.ts` |
| [`public.open_support_case`](../../supabase/sql-functions/public/open_support_case.sql) | 2 | `202611250275_store_staff_capabilities` | `app/actions/operations.ts` |
| [`public.open_support_ticket`](../../supabase/sql-functions/public/open_support_ticket.sql) | 2 | `202611250275_store_staff_capabilities` | `app/actions/credit-lists.ts` |
| [`public.operator_announcement_page`](../../supabase/sql-functions/public/operator_announcement_page.sql) | 1 | `202611280489_operator_announcement_page` | `app/operador/comunicados/page.tsx` |
| [`public.operator_customer_contact_info`](../../supabase/sql-functions/public/operator_customer_contact_info.sql) | 1 | `202611060125_customer_contact_verification` | `app/actions/customer-contacts.ts`, `app/operador/clientes/[id]/contatos/page.tsx` |
| [`public.operator_customer_inbox_metrics`](../../supabase/sql-functions/public/operator_customer_inbox_metrics.sql) | 1 | `202611270466_operator_customer_inbox_metrics` | `app/operador/atendimentos/requests-view.tsx` |
| [`public.operator_customer_list`](../../supabase/sql-functions/public/operator_customer_list.sql) | 6 | `202612200549_operator_customers_by_store` | `lib/operator/customers.ts` |
| [`public.operator_customer_request_inbox`](../../supabase/sql-functions/public/operator_customer_request_inbox.sql) | 1 | `202611280499_operator_customer_request_inbox` | `app/operador/atendimentos/requests-view.tsx` |
| [`public.operator_finance_customer`](../../supabase/sql-functions/public/operator_finance_customer.sql) | 1 | `202611260468_operator_customer_search_privacy` | `app/operador/cpf/r/[ref]/page.tsx`, `app/operador/vendas/page.tsx` |
| [`public.operator_function_reply_support`](../../supabase/sql-functions/public/operator_function_reply_support.sql) | 1 | `202611260464_scoped_operator_workspaces` | `app/operador/funcoes/actions.ts` |
| [`public.operator_function_support`](../../supabase/sql-functions/public/operator_function_support.sql) | 1 | `202611260464_scoped_operator_workspaces` | `app/operador/funcoes/page.tsx` |
| [`public.operator_inbox_messages`](../../supabase/sql-functions/public/operator_inbox_messages.sql) | 1 | `202611010041_operator_panel_features` | `app/operador/caixa/inbox-view.tsx`, `lib/nav-counts.ts` |
| [`public.operator_invalid_contacts`](../../supabase/sql-functions/public/operator_invalid_contacts.sql) | 2 | `202611260440_optional_customer_email` | `app/operador/contatos-invalidos/page.tsx` |
| [`public.operator_ratings_totals`](../../supabase/sql-functions/public/operator_ratings_totals.sql) | 1 | `202611260289_operator_ratings_totals` | `app/operador/avaliacoes/page.tsx` |
| [`public.operator_search_customers`](../../supabase/sql-functions/public/operator_search_customers.sql) | 1 | `202611260468_operator_customer_search_privacy` | `app/operador/busca/search-results.tsx` |
| [`public.operator_similar_customers`](../../supabase/sql-functions/public/operator_similar_customers.sql) | 3 | `202611260461_customer_similarity_review` | — |
| [`public.operator_update_customer_request`](../../supabase/sql-functions/public/operator_update_customer_request.sql) | 1 | `202611120167_operator_workflow` | `app/actions/customer-requests.ts`, `app/actions/inbox.ts` |
| [`public.operator_update_support_ticket`](../../supabase/sql-functions/public/operator_update_support_ticket.sql) | 3 | `202611260392_support_response_deadlines` | `app/actions/inbox.ts`, `app/actions/operations.ts` |
| [`public.operator_whatsapp_sender_registry_managed`](../../supabase/sql-functions/public/operator_whatsapp_sender_registry_managed.sql) | 1 | `202612040536_remove_whatsapp_sender` | `app/actions/whatsapp.ts`, `app/operador/whatsapp/page.tsx` |
| [`public.operator_whatsapp_senders`](../../supabase/sql-functions/public/operator_whatsapp_senders.sql) | 1 | `202611150197_whatsapp_sender_instances` | `app/actions/whatsapp.ts`, `app/operador/whatsapp/page.tsx` |
| [`public.orphan_customer_attachment_objects`](../../supabase/sql-functions/public/orphan_customer_attachment_objects.sql) | 1 | `202611050113_customer_attachment_paths` | `app/api/cron/notificacoes/route.ts` |
| [`public.orphan_support_attachment_objects`](../../supabase/sql-functions/public/orphan_support_attachment_objects.sql) | 1 | `202611120179_privacy_cleanup` | `app/api/cron/notificacoes/route.ts` |
| [`public.public_support_info`](../../supabase/sql-functions/public/public_support_info.sql) | 1 | `202611010046_wave3_improvements` | — |
| [`public.purge_store_api_request_buckets`](../../supabase/sql-functions/public/purge_store_api_request_buckets.sql) | 2 | `202611270443_store_api_product_write` | `app/api/cron/retencao/route.ts` |
| [`public.push_subscribe`](../../supabase/sql-functions/public/push_subscribe.sql) | 1 | `202611040076_push_subscriptions` | `app/actions/push.ts` |
| [`public.record_provider_request`](../../supabase/sql-functions/public/record_provider_request.sql) | 1 | `202611270478_provider_request_metrics` | `lib/provider-observability.ts` |
| [`public.register_customer_attachment`](../../supabase/sql-functions/public/register_customer_attachment.sql) | 3 | `202611050113_customer_attachment_paths` | — |
| [`public.register_customer_attachment_version`](../../supabase/sql-functions/public/register_customer_attachment_version.sql) | 3 | `202611260309_customer_attachment_preflight` | `lib/customer/attachment.ts` |
| [`public.register_operator_request_attachment`](../../supabase/sql-functions/public/register_operator_request_attachment.sql) | 2 | `202611120175_security_fixes` | `app/api/operador/atendimentos/anexo/route.ts` |
| [`public.register_support_attachment`](../../supabase/sql-functions/public/register_support_attachment.sql) | 3 | `202611250275_store_staff_capabilities` | `lib/support-attachments.ts` |
| [`public.remove_operator_whatsapp_sender`](../../supabase/sql-functions/public/remove_operator_whatsapp_sender.sql) | 1 | `202612040536_remove_whatsapp_sender` | `app/actions/whatsapp.ts` |
| [`public.reopen_support_ticket`](../../supabase/sql-functions/public/reopen_support_ticket.sql) | 3 | `202611250275_store_staff_capabilities` | `app/actions/operations.ts` |
| [`public.reply_customer_rating`](../../supabase/sql-functions/public/reply_customer_rating.sql) | 1 | `202611120173_growth_reports_module` | `app/actions/growth.ts` |
| [`public.reply_support_case`](../../supabase/sql-functions/public/reply_support_case.sql) | 1 | `202611250264_support_center` | `app/actions/operations.ts` |
| [`public.reply_support_ticket`](../../supabase/sql-functions/public/reply_support_ticket.sql) | 2 | `202611250275_store_staff_capabilities` | — |
| [`public.request_reconciliation_link`](../../supabase/sql-functions/public/request_reconciliation_link.sql) | 3 | `202611260320_reconciliation_step_up` | `app/actions/reconciliation-resolution.ts` |
| [`public.request_store_terms_closure`](../../supabase/sql-functions/public/request_store_terms_closure.sql) | 1 | `202611260365_store_terms_closure_requests` | `app/actions/store-terms-closure.ts` |
| [`public.reserve_support_assistant`](../../supabase/sql-functions/public/reserve_support_assistant.sql) | 3 | `202611300530_store_assistant_all_members` | `app/actions/store-assistant.ts`, `app/actions/support-assistant.ts` |
| [`public.retry_notification_job`](../../supabase/sql-functions/public/retry_notification_job.sql) | 4 | `202611210229_notification_unknown_no_retry` | `app/actions/applications.ts` |
| [`public.save_customer_registration`](../../supabase/sql-functions/public/save_customer_registration.sql) | 3 | `202611250275_store_staff_capabilities` | `app/actions/customer-management.ts` |
| [`public.save_message_template`](../../supabase/sql-functions/public/save_message_template.sql) | 2 | `202611010033_requested_docs_receipts_upload_verify` | `app/actions/operations.ts` |
| [`public.save_operator_whatsapp_sender`](../../supabase/sql-functions/public/save_operator_whatsapp_sender.sql) | 3 | `202612040536_remove_whatsapp_sender` | `app/actions/whatsapp.ts` |
| [`public.set_beneficiary_contact`](../../supabase/sql-functions/public/set_beneficiary_contact.sql) | 4 | `202611110164_beneficiary_address` | `app/actions/fees.ts` |
| [`public.set_platform_notice`](../../supabase/sql-functions/public/set_platform_notice.sql) | 1 | `202611010029_panel_improvements` | `app/actions/improvements.ts` |
| [`public.set_store_notification_preference`](../../supabase/sql-functions/public/set_store_notification_preference.sql) | 1 | `202611260425_store_notification_preferences` | `app/loja/notificacoes/preferencias/actions.ts` |
| [`public.set_store_whatsapp`](../../supabase/sql-functions/public/set_store_whatsapp.sql) | 1 | `202611040065_store_whatsapp` | `app/actions/store-edits.ts` |
| [`public.start_customer_contact_change`](../../supabase/sql-functions/public/start_customer_contact_change.sql) | 2 | `202611260440_optional_customer_email` | `app/actions/customer-contacts.ts` |
| [`public.start_customer_registration`](../../supabase/sql-functions/public/start_customer_registration.sql) | 1 | `202611260283_customer_registration` | — |
| [`public.start_customer_verification`](../../supabase/sql-functions/public/start_customer_verification.sql) | 1 | `202611010033_requested_docs_receipts_upload_verify` | `app/actions/flow.ts` |
| [`public.store_agenda_contact`](../../supabase/sql-functions/public/store_agenda_contact.sql) | 2 | `202611250275_store_staff_capabilities` | `app/actions/panel-completion.ts` |
| [`public.store_agenda_contact_history`](../../supabase/sql-functions/public/store_agenda_contact_history.sql) | 1 | `202611090142_store_agenda_contacts` | `app/loja/agenda/page.tsx` |
| [`public.store_customer_list`](../../supabase/sql-functions/public/store_customer_list.sql) | 4 | `202611120177_store_saved_filters_groups` | `app/api/loja/home-insights/route.ts`, `app/loja/clientes/exportar/route.ts`, `app/loja/clientes/page.tsx` |
| [`public.store_customer_neighborhoods`](../../supabase/sql-functions/public/store_customer_neighborhoods.sql) | 1 | `202611040073_store_customer_list` | `app/loja/clientes/page.tsx` |
| [`public.store_customer_tag`](../../supabase/sql-functions/public/store_customer_tag.sql) | 2 | `202611250278_store_reporting_scopes` | `app/actions/wave2.ts` |
| [`public.store_member_emails`](../../supabase/sql-functions/public/store_member_emails.sql) | 3 | `202611280511_review_followups` | `app/actions/operator-tools.ts`, `app/loja/historico/page.tsx`, `app/loja/mural/page.tsx` +5 |
| [`public.store_notification_preferences`](../../supabase/sql-functions/public/store_notification_preferences.sql) | 1 | `202611260425_store_notification_preferences` | `app/loja/notificacoes/preferencias/page.tsx` |
| [`public.store_notification_recipients`](../../supabase/sql-functions/public/store_notification_recipients.sql) | 1 | `202611260425_store_notification_preferences` | `app/api/cron/notificacoes/route.ts`, `lib/push/send.ts` |
| [`public.store_terms_closure_requests`](../../supabase/sql-functions/public/store_terms_closure_requests.sql) | 2 | `202611260369_review_store_terms_closure` | `app/operador/configuracoes/contratos-loja/page.tsx` |
| [`public.store_terms_notice_banner`](../../supabase/sql-functions/public/store_terms_notice_banner.sql) | 1 | `202611260364_store_terms_notice_delivery` | `app/loja/layout.tsx` |
| [`public.store_terms_upcoming_notice`](../../supabase/sql-functions/public/store_terms_upcoming_notice.sql) | 1 | `202611260363_store_terms_upcoming_notice` | `app/loja/contratos/page.tsx` |
| [`public.support_center_page`](../../supabase/sql-functions/public/support_center_page.sql) | 2 | `202611260392_support_response_deadlines` | `app/operador/suporte/operator-support-inbox.tsx`, `components/support-inbox.tsx` |
| [`public.support_inbox_page`](../../supabase/sql-functions/public/support_inbox_page.sql) | 1 | `202611060126_support_pagination` | — |
| [`public.support_response_deadline`](../../supabase/sql-functions/public/support_response_deadline.sql) | 1 | `202611260392_support_response_deadlines` | `components/support.tsx` |
| [`public.unit_network_notices`](../../supabase/sql-functions/public/unit_network_notices.sql) | 1 | `202611280514_network_notices` | `app/loja/comunicados/page.tsx` |
| [`public.update_customer_announcement`](../../supabase/sql-functions/public/update_customer_announcement.sql) | 1 | `202611040064_operator_edit_undo` | `app/actions/operator-edits.ts` |
| [`public.update_customer_reference`](../../supabase/sql-functions/public/update_customer_reference.sql) | 3 | `202611250275_store_staff_capabilities` | `app/actions/customer-management.ts` |
| [`public.update_network_unit_contacts`](../../supabase/sql-functions/public/update_network_unit_contacts.sql) | 1 | `202611300534_network_unit_contacts` | `app/actions/network-contacts.ts` |
| [`public.update_store_announcement`](../../supabase/sql-functions/public/update_store_announcement.sql) | 2 | `202611280489_operator_announcement_page` | `app/actions/operator-edits.ts` |
| [`public.update_store_contacts`](../../supabase/sql-functions/public/update_store_contacts.sql) | 1 | `202611260282_store_profile_contacts_only` | `app/actions/stores.ts` |

## Lojas, unidades e rede

| Função | Versões | Última migration | Chamada pelo app |
|---|---:|---|---|
| [`private.accept_network_staff_invite`](../../supabase/sql-functions/private/accept_network_staff_invite.sql) | 1 | `202611250276_network_staff` | — |
| [`private.account_store_units`](../../supabase/sql-functions/private/account_store_units.sql) | 1 | `202611250274_store_network_access` | — |
| [`private.active_unit`](../../supabase/sql-functions/private/active_unit.sql) | 2 | `202611250274_store_network_access` | — |
| [`private.administered_units`](../../supabase/sql-functions/private/administered_units.sql) | 2 | `202611250274_store_network_access` | — |
| [`private.apply_due_platform_tariff`](../../supabase/sql-functions/private/apply_due_platform_tariff.sql) | 1 | `202611260380_platform_tariff_vigency` | — |
| [`private.apply_matrix_branch_signup`](../../supabase/sql-functions/private/apply_matrix_branch_signup.sql) | 1 | `202611260412_matrix_branch_requests` | — |
| [`private.apply_store_registration`](../../supabase/sql-functions/private/apply_store_registration.sql) | 4 | `202611220249_store_document_approval_lock` | — |
| [`private.approve_financial_settings_before_tariff_vigency`](../../supabase/sql-functions/private/approve_financial_settings_before_tariff_vigency.sql) | — | — | — |
| [`private.assert_network_staff_grants`](../../supabase/sql-functions/private/assert_network_staff_grants.sql) | 1 | `202611250276_network_staff` | — |
| [`private.assert_primary_unit_admin`](../../supabase/sql-functions/private/assert_primary_unit_admin.sql) | 2 | `202611250274_store_network_access` | — |
| [`private.assert_store_not_blocked`](../../supabase/sql-functions/private/assert_store_not_blocked.sql) | 1 | `202610310013_setup_block_and_operator_whatsapp` | — |
| [`private.assert_store_not_blocked_on_submit`](../../supabase/sql-functions/private/assert_store_not_blocked_on_submit.sql) | 1 | `202610310015_audit_fixes` | — |
| [`private.assert_unit_admin`](../../supabase/sql-functions/private/assert_unit_admin.sql) | 1 | `202611130189_unit_overview_team` | — |
| [`private.assign_store_staff`](../../supabase/sql-functions/private/assign_store_staff.sql) | — | — | `app/actions/team.ts` |
| [`private.available_store_terms_offer`](../../supabase/sql-functions/private/available_store_terms_offer.sql) | 3 | `202611260368_early_store_terms_acceptance` | — |
| [`private.branch_team_editable_capabilities`](../../supabase/sql-functions/private/branch_team_editable_capabilities.sql) | 1 | `202611260415_delegate_branch_team` | — |
| [`private.check_store_terms_effective_on`](../../supabase/sql-functions/private/check_store_terms_effective_on.sql) | 2 | `202611260360_store_terms_release_sources` | — |
| [`private.check_store_terms_offer_proof`](../../supabase/sql-functions/private/check_store_terms_offer_proof.sql) | 1 | `202611260330_store_terms_representation` | — |
| [`private.claim_network_staff_invite`](../../supabase/sql-functions/private/claim_network_staff_invite.sql) | — | — | `app/actions/network-team.ts` |
| [`private.clear_network_block`](../../supabase/sql-functions/private/clear_network_block.sql) | 1 | `202612080537_network_staff_admin` | — |
| [`private.consume_store_api_bucket`](../../supabase/sql-functions/private/consume_store_api_bucket.sql) | 1 | `202611270440_store_api_auth` | — |
| [`private.current_field_agent`](../../supabase/sql-functions/private/current_field_agent.sql) | 1 | `202611030059_field_team` | — |
| [`private.current_store_id`](../../supabase/sql-functions/private/current_store_id.sql) | 3 | `202611130186_multiple_units` | — |
| [`private.delegated_branch_team_matrix`](../../supabase/sql-functions/private/delegated_branch_team_matrix.sql) | 1 | `202611260415_delegate_branch_team` | — |
| [`private.export_store_import_errors`](../../supabase/sql-functions/private/export_store_import_errors.sql) | — | — | — |
| [`private.field_can_see`](../../supabase/sql-functions/private/field_can_see.sql) | 1 | `202611030059_field_team` | — |
| [`private.field_commercial_data`](../../supabase/sql-functions/private/field_commercial_data.sql) | 1 | `202611090140_module_exports` | — |
| [`private.field_goal_activity_results`](../../supabase/sql-functions/private/field_goal_activity_results.sql) | — | — | — |
| [`private.import_store_api_batch`](../../supabase/sql-functions/private/import_store_api_batch.sql) | 1 | `202611270444_store_api_customer_write` | — |
| [`private.install_store_terms_offers`](../../supabase/sql-functions/private/install_store_terms_offers.sql) | 2 | `202611260360_store_terms_release_sources` | — |
| [`private.is_network_branch_manager`](../../supabase/sql-functions/private/is_network_branch_manager.sql) | 1 | `202612080537_network_staff_admin` | — |
| [`private.is_store_admin`](../../supabase/sql-functions/private/is_store_admin.sql) | 3 | `202611130186_multiple_units` | — |
| [`private.is_unit_owner`](../../supabase/sql-functions/private/is_unit_owner.sql) | 1 | `202611130186_multiple_units` | — |
| [`private.link_signup_revision`](../../supabase/sql-functions/private/link_signup_revision.sql) | 1 | `202611060121_admin_management_actions` | — |
| [`private.lock_matrix_branch_parent`](../../supabase/sql-functions/private/lock_matrix_branch_parent.sql) | 1 | `202611260412_matrix_branch_requests` | — |
| [`private.matrix_branch_parent_ready`](../../supabase/sql-functions/private/matrix_branch_parent_ready.sql) | 1 | `202611260412_matrix_branch_requests` | — |
| [`private.network_report_units`](../../supabase/sql-functions/private/network_report_units.sql) | 1 | `202611260410_store_network_comparison_export` | — |
| [`private.network_root_id`](../../supabase/sql-functions/private/network_root_id.sql) | 1 | `202611250274_store_network_access` | — |
| [`private.network_staff_eligible`](../../supabase/sql-functions/private/network_staff_eligible.sql) | 1 | `202611250276_network_staff` | — |
| [`private.network_units`](../../supabase/sql-functions/private/network_units.sql) | 1 | `202611250274_store_network_access` | — |
| [`private.notify_fee`](../../supabase/sql-functions/private/notify_fee.sql) | 1 | `202611010024_notification_center` | — |
| [`private.notify_platform_tariff_release`](../../supabase/sql-functions/private/notify_platform_tariff_release.sql) | 1 | `202611260380_platform_tariff_vigency` | — |
| [`private.notify_store`](../../supabase/sql-functions/private/notify_store.sql) | 2 | `202611130186_multiple_units` | — |
| [`private.operator_blocked_store_ids`](../../supabase/sql-functions/private/operator_blocked_store_ids.sql) | 1 | `202611270456_store_directory_billing_batch` | — |
| [`private.owner_has_unit`](../../supabase/sql-functions/private/owner_has_unit.sql) | 1 | `202611130186_multiple_units` | — |
| [`private.platform_tariff_keys`](../../supabase/sql-functions/private/platform_tariff_keys.sql) | 1 | `202611260380_platform_tariff_vigency` | — |
| [`private.platform_tariff_periods`](../../supabase/sql-functions/private/platform_tariff_periods.sql) | 1 | `202611260380_platform_tariff_vigency` | — |
| [`private.platform_tariff_values`](../../supabase/sql-functions/private/platform_tariff_values.sql) | 1 | `202611260380_platform_tariff_vigency` | — |
| [`private.platform_tariffs_conflict_with_terms`](../../supabase/sql-functions/private/platform_tariffs_conflict_with_terms.sql) | 1 | `202611260380_platform_tariff_vigency` | — |
| [`private.prepare_network_staff`](../../supabase/sql-functions/private/prepare_network_staff.sql) | — | — | `app/actions/network-team.ts` |
| [`private.prevent_published_store_terms_changes`](../../supabase/sql-functions/private/prevent_published_store_terms_changes.sql) | 1 | `202611260324_store_terms_evidence` | — |
| [`private.protect_store_fee_batch`](../../supabase/sql-functions/private/protect_store_fee_batch.sql) | 1 | `202611280484_store_fee_batch_reservation` | — |
| [`private.ready_store_terms_units`](../../supabase/sql-functions/private/ready_store_terms_units.sql) | 1 | `202611260331_store_terms_unit_readiness` | — |
| [`private.refuse_unit_correction_invite`](../../supabase/sql-functions/private/refuse_unit_correction_invite.sql) | 1 | `202611130186_multiple_units` | — |
| [`private.remove_network_staff`](../../supabase/sql-functions/private/remove_network_staff.sql) | — | — | `app/actions/network-team.ts` |
| [`private.require_store_terms_administrator`](../../supabase/sql-functions/private/require_store_terms_administrator.sql) | 1 | `202611260326_store_terms_publication` | — |
| [`private.restart_monthly_fees_after_reactivation`](../../supabase/sql-functions/private/restart_monthly_fees_after_reactivation.sql) | 1 | `202611260299_store_reactivation_fees` | — |
| [`private.return_cancelled_phone_unit`](../../supabase/sql-functions/private/return_cancelled_phone_unit.sql) | 1 | `202612100544_cellular_imei_reservations` | — |
| [`private.save_network_staff`](../../supabase/sql-functions/private/save_network_staff.sql) | — | — | `app/actions/network-team.ts` |
| [`private.sell_reserved_phone_unit`](../../supabase/sql-functions/private/sell_reserved_phone_unit.sql) | 1 | `202612100544_cellular_imei_reservations` | — |
| [`private.set_platform_fees`](../../supabase/sql-functions/private/set_platform_fees.sql) | — | — | `app/actions/fees.ts` |
| [`private.set_store_fees_with_setup`](../../supabase/sql-functions/private/set_store_fees_with_setup.sql) | — | — | `app/actions/compliance.ts` |
| [`private.set_store_staff_active`](../../supabase/sql-functions/private/set_store_staff_active.sql) | — | — | `app/actions/team.ts` |
| [`private.set_store_staff_profile`](../../supabase/sql-functions/private/set_store_staff_profile.sql) | — | — | `app/actions/team.ts` |
| [`private.set_unit_staff_profile`](../../supabase/sql-functions/private/set_unit_staff_profile.sql) | — | — | `app/actions/team.ts` |
| [`private.settle_store_fee_batch`](../../supabase/sql-functions/private/settle_store_fee_batch.sql) | 1 | `202611280484_store_fee_batch_reservation` | — |
| [`private.signup_token_hash`](../../supabase/sql-functions/private/signup_token_hash.sql) | 1 | `202611040100_store_signup_links` | — |
| [`private.staff_can`](../../supabase/sql-functions/private/staff_can.sql) | 1 | `202611250275_store_staff_capabilities` | — |
| [`private.staff_state_after_account_status`](../../supabase/sql-functions/private/staff_state_after_account_status.sql) | 1 | `202611250276_network_staff` | — |
| [`private.store_agenda_context`](../../supabase/sql-functions/private/store_agenda_context.sql) | 2 | `202611250275_store_staff_capabilities` | — |
| [`private.store_agenda_data`](../../supabase/sql-functions/private/store_agenda_data.sql) | 4 | `202611250275_store_staff_capabilities` | — |
| [`private.store_api_read_unit`](../../supabase/sql-functions/private/store_api_read_unit.sql) | 1 | `202611270442_store_api_resource_reads` | — |
| [`private.store_benchmarks`](../../supabase/sql-functions/private/store_benchmarks.sql) | — | — | `app/api/loja/home-insights/route.ts`, `app/loja/relatorios/page.tsx` |
| [`private.store_event_context`](../../supabase/sql-functions/private/store_event_context.sql) | 1 | `202612200548_store_event_visibility_context` | — |
| [`private.store_event_visible`](../../supabase/sql-functions/private/store_event_visible.sql) | 1 | `202612200548_store_event_visibility_context` | — |
| [`private.store_fee_batch_summary`](../../supabase/sql-functions/private/store_fee_batch_summary.sql) | 1 | `202611280484_store_fee_batch_reservation` | — |
| [`private.store_goal_member_is_active`](../../supabase/sql-functions/private/store_goal_member_is_active.sql) | 1 | `202611260430_store_reporting_team` | — |
| [`private.store_insights`](../../supabase/sql-functions/private/store_insights.sql) | — | — | `app/loja/desempenho/page.tsx`, `app/loja/tv/page.tsx` |
| [`private.store_interests_data`](../../supabase/sql-functions/private/store_interests_data.sql) | 2 | `202611250275_store_staff_capabilities` | — |
| [`private.store_is_blocked`](../../supabase/sql-functions/private/store_is_blocked.sql) | 4 | `202611270456_store_directory_billing_batch` | — |
| [`private.store_onboarding_progress`](../../supabase/sql-functions/private/store_onboarding_progress.sql) | 1 | `202611260391_store_onboarding_progress` | — |
| [`private.store_portfolio_positions`](../../supabase/sql-functions/private/store_portfolio_positions.sql) | 1 | `202611260453_store_portfolio_history` | — |
| [`private.store_reporting_team`](../../supabase/sql-functions/private/store_reporting_team.sql) | 1 | `202611260430_store_reporting_team` | `app/actions/store-tools.ts`, `app/loja/desempenho/exportar/route.ts`, `app/loja/desempenho/page.tsx` +1 |
| [`private.store_sees_all`](../../supabase/sql-functions/private/store_sees_all.sql) | 2 | `202611250275_store_staff_capabilities` | — |
| [`private.store_terms_branch_candidates`](../../supabase/sql-functions/private/store_terms_branch_candidates.sql) | 1 | `202611260367_store_terms_branch_offers` | — |
| [`private.store_terms_pdf_evidence`](../../supabase/sql-functions/private/store_terms_pdf_evidence.sql) | 1 | `202611260334_store_terms_pdf_copy` | — |
| [`private.store_terms_release_ready`](../../supabase/sql-functions/private/store_terms_release_ready.sql) | 3 | `202611260360_store_terms_release_sources` | — |
| [`private.store_terms_required`](../../supabase/sql-functions/private/store_terms_required.sql) | 2 | `202611260364_store_terms_notice_delivery` | `app/inicio/page.tsx`, `app/loja/layout.tsx`, `app/loja/solicitacoes/nova/page.tsx` |
| [`private.store_terms_source_rows`](../../supabase/sql-functions/private/store_terms_source_rows.sql) | 1 | `202611260360_store_terms_release_sources` | — |
| [`private.summary_store_scope`](../../supabase/sql-functions/private/summary_store_scope.sql) | 1 | `202610310008_cancellations_and_dashboards` | — |
| [`private.unit_can`](../../supabase/sql-functions/private/unit_can.sql) | 2 | `202611250275_store_staff_capabilities` | — |
| [`private.unit_people`](../../supabase/sql-functions/private/unit_people.sql) | 1 | `202611280511_review_followups` | — |
| [`private.valid_store_api_key_scopes`](../../supabase/sql-functions/private/valid_store_api_key_scopes.sql) | 2 | `202611300525_store_api_customers_installments` | — |
| [`private.version_store_note_completion`](../../supabase/sql-functions/private/version_store_note_completion.sql) | 1 | `202611260293_store_note_completion_undo` | — |
| [`private.works_outside_network`](../../supabase/sql-functions/private/works_outside_network.sql) | 1 | `202612080537_network_staff_admin` | — |
| [`public.append_store_bulk_import`](../../supabase/sql-functions/public/append_store_bulk_import.sql) | 1 | `202611270458_store_bulk_import` | `app/actions/bulk-import.ts` |
| [`public.apply_network_store_defaults`](../../supabase/sql-functions/public/apply_network_store_defaults.sql) | 1 | `202611280515_network_store_defaults` | `app/actions/network-settings.ts` |
| [`public.approve_store_signup`](../../supabase/sql-functions/public/approve_store_signup.sql) | 3 | `202611170201_branch_store_commerce_invites` | `app/actions/store-signup.ts` |
| [`public.assign_store_membership`](../../supabase/sql-functions/public/assign_store_membership.sql) | 2 | `202611010025_operator_roles` | `app/actions/store-signup.ts`, `app/actions/stores.ts` |
| [`public.assign_store_staff`](../../supabase/sql-functions/public/assign_store_staff.sql) | 3 | `202611260316_store_team_step_up` | `app/actions/team.ts` |
| [`public.attach_store_signup_status_token`](../../supabase/sql-functions/public/attach_store_signup_status_token.sql) | 1 | `202611100150_store_signup_tracking` | `app/actions/store-signup.ts` |
| [`public.available_phone_units`](../../supabase/sql-functions/public/available_phone_units.sql) | 1 | `202612100544_cellular_imei_reservations` | `app/loja/solicitacoes/nova/page.tsx` |
| [`public.begin_store_terms_signing`](../../supabase/sql-functions/public/begin_store_terms_signing.sql) | 1 | `202611260327_store_terms_signing` | `app/actions/store-terms-signing.ts` |
| [`public.branch_links_for_store`](../../supabase/sql-functions/public/branch_links_for_store.sql) | 1 | `202611010052_branch_links_list` | `lib/operator/load-store.ts` |
| [`public.can_edit_delegated_branch_team`](../../supabase/sql-functions/public/can_edit_delegated_branch_team.sql) | 1 | `202611260415_delegate_branch_team` | `app/loja/equipe/page.tsx` |
| [`public.cancel_store_fee`](../../supabase/sql-functions/public/cancel_store_fee.sql) | 2 | `202611010025_operator_roles` | `app/actions/fees.ts` |
| [`public.capture_store_portfolio_months`](../../supabase/sql-functions/public/capture_store_portfolio_months.sql) | 1 | `202611260453_store_portfolio_history` | `app/api/cron/retencao/route.ts` |
| [`public.claim_field_ficha_confirmation`](../../supabase/sql-functions/public/claim_field_ficha_confirmation.sql) | 1 | `202611280490_field_ficha_confirmation_claim` | `app/actions/field.ts` |
| [`public.claim_network_staff_invite`](../../supabase/sql-functions/public/claim_network_staff_invite.sql) | 2 | `202611260316_store_team_step_up` | `app/actions/network-team.ts` |
| [`public.claim_store_fee_warnings`](../../supabase/sql-functions/public/claim_store_fee_warnings.sql) | 2 | `202611280511_review_followups` | `app/api/cron/notificacoes/route.ts` |
| [`public.claim_store_terms_pdf_copy`](../../supabase/sql-functions/public/claim_store_terms_pdf_copy.sql) | 1 | `202611260334_store_terms_pdf_copy` | `lib/contracts/store-terms-pdf-copy.ts` |
| [`public.clear_store_signup_cnpj_card`](../../supabase/sql-functions/public/clear_store_signup_cnpj_card.sql) | 1 | `202611050110_store_signup_document_retention` | `app/actions/store-signup.ts`, `app/actions/stores.ts` |
| [`public.close_store_fee_batch`](../../supabase/sql-functions/public/close_store_fee_batch.sql) | 1 | `202611280484_store_fee_batch_reservation` | `lib/bank/store-fee-batch.ts` |
| [`public.correct_open_store_fee`](../../supabase/sql-functions/public/correct_open_store_fee.sql) | 1 | `202611060120_financial_management_actions` | — |
| [`public.create_store`](../../supabase/sql-functions/public/create_store.sql) | 2 | `202611010025_operator_roles` | `app/actions/stores.ts` |
| [`public.create_store_api_key`](../../supabase/sql-functions/public/create_store_api_key.sql) | 1 | `202611260447_store_api_keys` | `app/loja/integracoes/actions.ts` |
| [`public.create_store_signup_invite`](../../supabase/sql-functions/public/create_store_signup_invite.sql) | 1 | `202611040100_store_signup_links` | — |
| [`public.create_targeted_store_signup_invite`](../../supabase/sql-functions/public/create_targeted_store_signup_invite.sql) | 2 | `202611250270_automotive_store_segments` | `app/actions/store-signup.ts` |
| [`public.current_unit`](../../supabase/sql-functions/public/current_unit.sql) | 2 | `202611250274_store_network_access` | `app/actions/units.ts`, `lib/auth/access.ts` |
| [`public.export_store_import_error_report`](../../supabase/sql-functions/public/export_store_import_error_report.sql) | 1 | `202611270458_store_bulk_import` | `app/loja/importacoes/[id]/erros/route.ts` |
| [`public.export_store_import_errors`](../../supabase/sql-functions/public/export_store_import_errors.sql) | 3 | `202611270458_store_bulk_import` | — |
| [`public.export_store_network`](../../supabase/sql-functions/public/export_store_network.sql) | 1 | `202611260410_store_network_comparison_export` | `app/unidades/resumo/exportar/route.ts` |
| [`public.export_store_terms_acceptances`](../../supabase/sql-functions/public/export_store_terms_acceptances.sql) | 1 | `202611260362_store_terms_acceptance_export` | `app/operador/configuracoes/contratos-loja/exportar/route.ts` |
| [`public.field_commercial_export`](../../supabase/sql-functions/public/field_commercial_export.sql) | 1 | `202611090140_module_exports` | — |
| [`public.field_commercial_page`](../../supabase/sql-functions/public/field_commercial_page.sql) | 2 | `202611090140_module_exports` | `components/commercial-alerts.tsx`, `lib/customer-field-modules-data.ts` |
| [`public.field_forms_page`](../../supabase/sql-functions/public/field_forms_page.sql) | 3 | `202611260421_field_form_progress` | `app/rua/page.tsx` |
| [`public.field_goal_results`](../../supabase/sql-functions/public/field_goal_results.sql) | 3 | `202611260422_field_goal_targets` | `lib/field-goal-results-data.ts` |
| [`public.field_modules_panel`](../../supabase/sql-functions/public/field_modules_panel.sql) | 1 | `202611090131_customer_field_modules` | — |
| [`public.field_opportunity_submit`](../../supabase/sql-functions/public/field_opportunity_submit.sql) | 3 | `202611260280_field_company_intake` | `app/actions/customer-field-modules.ts` |
| [`public.field_panel`](../../supabase/sql-functions/public/field_panel.sql) | 3 | `202611090131_customer_field_modules` | `app/rua/page.tsx` |
| [`public.field_save_goal`](../../supabase/sql-functions/public/field_save_goal.sql) | 1 | `202611090131_customer_field_modules` | — |
| [`public.field_save_goal_targets`](../../supabase/sql-functions/public/field_save_goal_targets.sql) | 1 | `202611260422_field_goal_targets` | `app/actions/customer-field-modules.ts` |
| [`public.field_save_opportunity`](../../supabase/sql-functions/public/field_save_opportunity.sql) | 1 | `202611090131_customer_field_modules` | `app/actions/customer-field-modules.ts` |
| [`public.field_store_list`](../../supabase/sql-functions/public/field_store_list.sql) | 2 | `202611260280_field_company_intake` | `app/rua/nova/page.tsx`, `lib/customer-field-modules-data.ts` |
| [`public.finish_store_terms_pdf_copy`](../../supabase/sql-functions/public/finish_store_terms_pdf_copy.sql) | 1 | `202611260334_store_terms_pdf_copy` | `lib/contracts/store-terms-pdf-copy.ts` |
| [`public.finish_store_terms_signing`](../../supabase/sql-functions/public/finish_store_terms_signing.sql) | 2 | `202611260334_store_terms_pdf_copy` | `app/actions/store-terms-signing.ts` |
| [`public.generate_monthly_fees`](../../supabase/sql-functions/public/generate_monthly_fees.sql) | 7 | `202611260380_platform_tariff_vigency` | `app/api/cron/notificacoes/route.ts` |
| [`public.get_store_api_monthly_usage`](../../supabase/sql-functions/public/get_store_api_monthly_usage.sql) | 1 | `202611270445_store_api_monthly_usage` | `app/loja/integracoes/page.tsx` |
| [`public.install_store_terms_branch`](../../supabase/sql-functions/public/install_store_terms_branch.sql) | 1 | `202611260367_store_terms_branch_offers` | `app/actions/store-terms-branch.ts` |
| [`public.list_store_api_changes`](../../supabase/sql-functions/public/list_store_api_changes.sql) | 1 | `202611300528_store_api_change_feed` | `lib/store/api-read.ts` |
| [`public.list_store_api_keys`](../../supabase/sql-functions/public/list_store_api_keys.sql) | 1 | `202611260447_store_api_keys` | `app/loja/integracoes/page.tsx` |
| [`public.list_store_api_resources`](../../supabase/sql-functions/public/list_store_api_resources.sql) | 4 | `202611300527_store_import_services` | `lib/store/api-read.ts` |
| [`public.lookup_store_api_resource`](../../supabase/sql-functions/public/lookup_store_api_resource.sql) | 1 | `202611270442_store_api_resource_reads` | `lib/store/api-read.ts` |
| [`public.mark_store_fee_paid`](../../supabase/sql-functions/public/mark_store_fee_paid.sql) | 4 | `202611260336_dual_ledger_approval` | `app/actions/fees.ts` |
| [`public.monthly_closing_by_store`](../../supabase/sql-functions/public/monthly_closing_by_store.sql) | 3 | `202611260342_asaas_refund_monthly_closing` | `app/operador/fechamento/exportar/route.ts`, `app/operador/fechamento/page.tsx`, `app/operador/tesouraria/page.tsx` |
| [`public.my_store_network`](../../supabase/sql-functions/public/my_store_network.sql) | 1 | `202611250274_store_network_access` | `app/actions/network-team.ts`, `app/inicio/matriz/route.ts`, `app/inicio/page.tsx` +12 |
| [`public.my_units`](../../supabase/sql-functions/public/my_units.sql) | 2 | `202611250274_store_network_access` | `app/loja/layout.tsx`, `app/unidades/page.tsx`, `app/unidades/resumo/page.tsx` |
| [`public.network_activity`](../../supabase/sql-functions/public/network_activity.sql) | 2 | `202612160546_credcompras_name` | `app/unidades/equipe/store-panel.tsx` |
| [`public.network_branch_team_managers`](../../supabase/sql-functions/public/network_branch_team_managers.sql) | 1 | `202611260415_delegate_branch_team` | `app/unidades/equipe/page.tsx` |
| [`public.network_goals`](../../supabase/sql-functions/public/network_goals.sql) | 1 | `202611280516_network_goals` | `app/unidades/metas/page.tsx` |
| [`public.network_staff`](../../supabase/sql-functions/public/network_staff.sql) | 1 | `202611250276_network_staff` | `app/unidades/equipe/page.tsx` |
| [`public.network_staff_controls`](../../supabase/sql-functions/public/network_staff_controls.sql) | 1 | `202612080537_network_staff_admin` | `app/unidades/equipe/page.tsx` |
| [`public.network_store_defaults`](../../supabase/sql-functions/public/network_store_defaults.sql) | 1 | `202611280515_network_store_defaults` | `app/unidades/padroes/page.tsx` |
| [`public.network_team_counts`](../../supabase/sql-functions/public/network_team_counts.sql) | 1 | `202612080537_network_staff_admin` | `app/unidades/equipe/page.tsx` |
| [`public.notify_idle_store_onboarding`](../../supabase/sql-functions/public/notify_idle_store_onboarding.sql) | 1 | `202611260391_store_onboarding_progress` | `app/api/cron/notificacoes/route.ts` |
| [`public.operator_fee_months`](../../supabase/sql-functions/public/operator_fee_months.sql) | 1 | `202611260286_operator_scale` | — |
| [`public.operator_field_summary`](../../supabase/sql-functions/public/operator_field_summary.sql) | 3 | `202611260298_field_commission_policy` | `app/operador/rua/page.tsx` |
| [`public.operator_function_team`](../../supabase/sql-functions/public/operator_function_team.sql) | 1 | `202611260463_scoped_operator_memberships` | `app/operador/equipe/funcoes/page.tsx` |
| [`public.operator_inactive_monthly_fees`](../../supabase/sql-functions/public/operator_inactive_monthly_fees.sql) | 1 | `202611260299_store_reactivation_fees` | `app/operador/mensalidades/revisao/page.tsx` |
| [`public.operator_set_field_goal`](../../supabase/sql-functions/public/operator_set_field_goal.sql) | 1 | `202611120173_growth_reports_module` | `app/actions/growth.ts` |
| [`public.operator_store_directory_metrics`](../../supabase/sql-functions/public/operator_store_directory_metrics.sql) | 1 | `202611260286_operator_scale` | — |
| [`public.operator_store_directory_snapshot`](../../supabase/sql-functions/public/operator_store_directory_snapshot.sql) | 2 | `202611270456_store_directory_billing_batch` | `app/operador/lojas/page.tsx` |
| [`public.operator_store_goals`](../../supabase/sql-functions/public/operator_store_goals.sql) | 1 | `202611010049_wave5_improvements` | `app/operador/saude-lojas/page.tsx` |
| [`public.operator_store_network_admin`](../../supabase/sql-functions/public/operator_store_network_admin.sql) | 1 | `202611250274_store_network_access` | `lib/operator/load-store.ts` |
| [`public.operator_store_onboarding_status`](../../supabase/sql-functions/public/operator_store_onboarding_status.sql) | 1 | `202611260391_store_onboarding_progress` | `app/operador/lojas/[id]/onboarding-progress.tsx` |
| [`public.operator_store_signup_invitation`](../../supabase/sql-functions/public/operator_store_signup_invitation.sql) | 1 | `202611260373_store_signup_access_resend` | `app/actions/store-signup.ts`, `lib/operator/load-store.ts` |
| [`public.operator_task_team_counts`](../../supabase/sql-functions/public/operator_task_team_counts.sql) | 4 | `202611120181_task_counts_done_week_visibility` | `app/operador/pendencias/page.tsx` |
| [`public.operator_team`](../../supabase/sql-functions/public/operator_team.sql) | 1 | `202611010025_operator_roles` | `app/operador/auditoria/page.tsx`, `app/operador/configuracoes/funcoes-em-teste/page.tsx`, `app/operador/configuracoes/historico/page.tsx` +6 |
| [`public.owner_units_summary`](../../supabase/sql-functions/public/owner_units_summary.sql) | 1 | `202611130189_unit_overview_team` | `app/unidades/equipe/page.tsx`, `app/unidades/page.tsx`, `app/unidades/resumo/page.tsx` |
| [`public.platform_tariff_schedule`](../../supabase/sql-functions/public/platform_tariff_schedule.sql) | 1 | `202611260380_platform_tariff_vigency` | `app/operador/configuracoes/tarifas/page.tsx` |
| [`public.prepare_network_staff`](../../supabase/sql-functions/public/prepare_network_staff.sql) | 2 | `202611260316_store_team_step_up` | `app/actions/network-team.ts` |
| [`public.prepare_store_bulk_import`](../../supabase/sql-functions/public/prepare_store_bulk_import.sql) | 1 | `202611270458_store_bulk_import` | `app/actions/bulk-import.ts` |
| [`public.process_store_bulk_import_batch`](../../supabase/sql-functions/public/process_store_bulk_import_batch.sql) | 1 | `202611270458_store_bulk_import` | `app/api/cron/importacoes/route.ts` |
| [`public.propose_store_terms_publication`](../../supabase/sql-functions/public/propose_store_terms_publication.sql) | 1 | `202611260326_store_terms_publication` | `app/actions/store-terms-publication.ts` |
| [`public.public_partner_stores`](../../supabase/sql-functions/public/public_partner_stores.sql) | 1 | `202611010043_wave1_improvements` | — |
| [`public.public_store_page`](../../supabase/sql-functions/public/public_store_page.sql) | 3 | `202611260386_public_simulation_limits` | — |
| [`public.public_store_visit`](../../supabase/sql-functions/public/public_store_visit.sql) | 2 | `202611260371_bound_public_store_visits` | `app/ficha/[slug]/store-form-visit.tsx` |
| [`public.publish_store_terms`](../../supabase/sql-functions/public/publish_store_terms.sql) | 1 | `202611260326_store_terms_publication` | `app/actions/store-terms-publication.ts` |
| [`public.queue_store_bulk_import`](../../supabase/sql-functions/public/queue_store_bulk_import.sql) | 1 | `202611270458_store_bulk_import` | `app/actions/bulk-import.ts` |
| [`public.read_store_bulk_import`](../../supabase/sql-functions/public/read_store_bulk_import.sql) | 1 | `202611270458_store_bulk_import` | `app/loja/importacoes/[id]/page.tsx` |
| [`public.reanalyze_store_signup`](../../supabase/sql-functions/public/reanalyze_store_signup.sql) | 1 | `202611060121_admin_management_actions` | `app/actions/admin-management.ts` |
| [`public.reassign_field_seller`](../../supabase/sql-functions/public/reassign_field_seller.sql) | 1 | `202611060120_financial_management_actions` | — |
| [`public.register_store`](../../supabase/sql-functions/public/register_store.sql) | 1 | `202611010032_store_full_registration` | `app/actions/store-registration.ts` |
| [`public.register_store_phone_unit`](../../supabase/sql-functions/public/register_store_phone_unit.sql) | 1 | `202612100544_cellular_imei_reservations` | `app/actions/catalog-management.ts` |
| [`public.reject_store_signup`](../../supabase/sql-functions/public/reject_store_signup.sql) | 1 | `202611040100_store_signup_links` | `app/actions/store-signup.ts` |
| [`public.remove_network_staff`](../../supabase/sql-functions/public/remove_network_staff.sql) | 2 | `202611260316_store_team_step_up` | `app/actions/network-team.ts` |
| [`public.reopen_store_fee`](../../supabase/sql-functions/public/reopen_store_fee.sql) | 1 | `202611040064_operator_edit_undo` | `app/actions/operator-edits.ts` |
| [`public.reserve_store_fee_batch`](../../supabase/sql-functions/public/reserve_store_fee_batch.sql) | 1 | `202611280484_store_fee_batch_reservation` | `lib/bank/store-fee-batch.ts` |
| [`public.reserve_store_terms_representation`](../../supabase/sql-functions/public/reserve_store_terms_representation.sql) | 1 | `202611260330_store_terms_representation` | `app/actions/store-terms-representation.ts` |
| [`public.return_store_signup_for_correction`](../../supabase/sql-functions/public/return_store_signup_for_correction.sql) | 2 | `202611170201_branch_store_commerce_invites` | `app/actions/admin-management.ts` |
| [`public.revoke_store_api_key`](../../supabase/sql-functions/public/revoke_store_api_key.sql) | 1 | `202611260447_store_api_keys` | `app/loja/integracoes/actions.ts` |
| [`public.revoke_store_signup_invite`](../../supabase/sql-functions/public/revoke_store_signup_invite.sql) | 1 | `202611040100_store_signup_links` | `app/actions/store-signup.ts` |
| [`public.save_network_staff`](../../supabase/sql-functions/public/save_network_staff.sql) | 2 | `202611260316_store_team_step_up` | `app/actions/network-team.ts` |
| [`public.save_operator_prospect`](../../supabase/sql-functions/public/save_operator_prospect.sql) | 1 | `202611090129_operator_modules` | `app/actions/operator-modules.ts` |
| [`public.save_store_import_column_model`](../../supabase/sql-functions/public/save_store_import_column_model.sql) | 2 | `202611260444_import_observations_and_source_lines` | `app/actions/import-column-models.ts` |
| [`public.save_store_terms_pdf_copy`](../../supabase/sql-functions/public/save_store_terms_pdf_copy.sql) | 1 | `202611260334_store_terms_pdf_copy` | `lib/contracts/store-terms-pdf-copy.ts` |
| [`public.save_store_unit_goals`](../../supabase/sql-functions/public/save_store_unit_goals.sql) | 1 | `202611260454_store_unit_goals` | `app/actions/unit-goals.ts` |
| [`public.set_field_agent`](../../supabase/sql-functions/public/set_field_agent.sql) | 2 | `202611060120_financial_management_actions` | `app/actions/field.ts` |
| [`public.set_field_seller_rate`](../../supabase/sql-functions/public/set_field_seller_rate.sql) | 1 | `202611030060_field_team_coordinator` | `app/actions/field.ts` |
| [`public.set_network_branch_team_delegation`](../../supabase/sql-functions/public/set_network_branch_team_delegation.sql) | 1 | `202611260415_delegate_branch_team` | `app/actions/branch-team.ts` |
| [`public.set_network_goal`](../../supabase/sql-functions/public/set_network_goal.sql) | 1 | `202611280516_network_goals` | `app/actions/network-settings.ts` |
| [`public.set_network_staff_active`](../../supabase/sql-functions/public/set_network_staff_active.sql) | 1 | `202612080537_network_staff_admin` | `app/actions/network-team.ts` |
| [`public.set_operation_goal`](../../supabase/sql-functions/public/set_operation_goal.sql) | 1 | `202611010048_wave4_improvements` | `app/actions/wave3.ts` |
| [`public.set_platform_fees`](../../supabase/sql-functions/public/set_platform_fees.sql) | 7 | `202611260380_platform_tariff_vigency` | `app/actions/fees.ts` |
| [`public.set_staff_visibility`](../../supabase/sql-functions/public/set_staff_visibility.sql) | 2 | `202611210226_primary_store_team_admin` | `app/actions/store-tools.ts` |
| [`public.set_store_active`](../../supabase/sql-functions/public/set_store_active.sql) | 2 | `202611010025_operator_roles` | `app/actions/stores.ts` |
| [`public.set_store_active_reason`](../../supabase/sql-functions/public/set_store_active_reason.sql) | 1 | `202611120171_stores_module` | `app/actions/stores.ts` |
| [`public.set_store_fees`](../../supabase/sql-functions/public/set_store_fees.sql) | 3 | `202611260344_dual_financial_settings` | — |
| [`public.set_store_fees_with_setup`](../../supabase/sql-functions/public/set_store_fees_with_setup.sql) | 3 | `202611260344_dual_financial_settings` | `app/actions/compliance.ts` |
| [`public.set_store_logo`](../../supabase/sql-functions/public/set_store_logo.sql) | 1 | `202611120177_store_saved_filters_groups` | `app/actions/store-edits.ts` |
| [`public.set_store_membership_active`](../../supabase/sql-functions/public/set_store_membership_active.sql) | 3 | `202611250276_network_staff` | `app/actions/stores.ts` |
| [`public.set_store_network_admin`](../../supabase/sql-functions/public/set_store_network_admin.sql) | 1 | `202611250274_store_network_access` | `app/actions/operator-store-network.ts` |
| [`public.set_store_notes`](../../supabase/sql-functions/public/set_store_notes.sql) | 1 | `202611010029_panel_improvements` | `app/actions/improvements.ts` |
| [`public.set_store_staff_active`](../../supabase/sql-functions/public/set_store_staff_active.sql) | 4 | `202611260316_store_team_step_up` | `app/actions/team.ts` |
| [`public.set_store_staff_profile`](../../supabase/sql-functions/public/set_store_staff_profile.sql) | 3 | `202611260316_store_team_step_up` | `app/actions/team.ts` |
| [`public.set_store_unblock`](../../supabase/sql-functions/public/set_store_unblock.sql) | 1 | `202611010029_panel_improvements` | `app/actions/improvements.ts` |
| [`public.set_unit_staff_profile`](../../supabase/sql-functions/public/set_unit_staff_profile.sql) | 3 | `202611260316_store_team_step_up` | `app/actions/team.ts` |
| [`public.stage_store_terms_release`](../../supabase/sql-functions/public/stage_store_terms_release.sql) | 1 | `202611260360_store_terms_release_sources` | `app/actions/store-terms-publication.ts` |
| [`public.start_store_bulk_import`](../../supabase/sql-functions/public/start_store_bulk_import.sql) | 1 | `202611270458_store_bulk_import` | `app/actions/bulk-import.ts` |
| [`public.store_agenda_export`](../../supabase/sql-functions/public/store_agenda_export.sql) | 2 | `202611250275_store_staff_capabilities` | — |
| [`public.store_agenda_page`](../../supabase/sql-functions/public/store_agenda_page.sql) | 2 | `202611090140_module_exports` | `app/loja/agenda/page.tsx` |
| [`public.store_approved_waiting_count`](../../supabase/sql-functions/public/store_approved_waiting_count.sql) | 1 | `202611260393_store_approved_waiting_count` | `app/loja/tv/page.tsx` |
| [`public.store_benchmarks`](../../supabase/sql-functions/public/store_benchmarks.sql) | 2 | `202611250278_store_reporting_scopes` | `app/api/loja/home-insights/route.ts`, `app/loja/relatorios/page.tsx` |
| [`public.store_cash_forecast`](../../supabase/sql-functions/public/store_cash_forecast.sql) | 2 | `202611280504_advance_payout_schedule` | `lib/store/cash-forecast.ts` |
| [`public.store_commercial_alerts`](../../supabase/sql-functions/public/store_commercial_alerts.sql) | 2 | `202611250275_store_staff_capabilities` | `components/commercial-alerts.tsx`, `lib/nav-counts.ts` |
| [`public.store_daily_cash`](../../supabase/sql-functions/public/store_daily_cash.sql) | 3 | `202611250275_store_staff_capabilities` | `app/loja/caixa/exportar/route.ts`, `app/loja/caixa/page.tsx` |
| [`public.store_effective_fees`](../../supabase/sql-functions/public/store_effective_fees.sql) | 1 | `202611020054_wave8_compliance_controls` | `app/actions/applications.ts`, `app/loja/ajuda/page.tsx`, `app/loja/mensalidade/page.tsx` +3 |
| [`public.store_feature_enabled`](../../supabase/sql-functions/public/store_feature_enabled.sql) | 1 | `202611270436_feature_flags` | `lib/store/feature-flags.ts` |
| [`public.store_fee_block_warning`](../../supabase/sql-functions/public/store_fee_block_warning.sql) | 1 | `202611040094_ux_payments` | `components/store/fee-block-banner.tsx` |
| [`public.store_fill_time`](../../supabase/sql-functions/public/store_fill_time.sql) | 1 | `202611040081_store_wave` | `app/loja/relatorios/page.tsx` |
| [`public.store_finance_period`](../../supabase/sql-functions/public/store_finance_period.sql) | 1 | `202611260403_store_finance_period` | `app/loja/financeiro/page.tsx` |
| [`public.store_home_summary`](../../supabase/sql-functions/public/store_home_summary.sql) | 1 | `202611040081_store_wave` | `lib/store/load-home.ts` |
| [`public.store_insights`](../../supabase/sql-functions/public/store_insights.sql) | 2 | `202611250278_store_reporting_scopes` | `app/loja/desempenho/page.tsx`, `app/loja/tv/page.tsx` |
| [`public.store_interests_export`](../../supabase/sql-functions/public/store_interests_export.sql) | 2 | `202611250275_store_staff_capabilities` | — |
| [`public.store_interests_list`](../../supabase/sql-functions/public/store_interests_list.sql) | 2 | `202611250275_store_staff_capabilities` | — |
| [`public.store_interests_page`](../../supabase/sql-functions/public/store_interests_page.sql) | 2 | `202611090140_module_exports` | `app/loja/orcamentos/[id]/pdf/route.ts`, `app/loja/orcamentos/page.tsx` |
| [`public.store_money_summary`](../../supabase/sql-functions/public/store_money_summary.sql) | 2 | `202611250275_store_staff_capabilities` | `lib/operator/load-store.ts` |
| [`public.store_month_summary`](../../supabase/sql-functions/public/store_month_summary.sql) | 4 | `202611260301_application_approval_expiry` | `app/api/cron/resumos/route.ts` |
| [`public.store_monthly_fee_receipt`](../../supabase/sql-functions/public/store_monthly_fee_receipt.sql) | 1 | `202611260407_store_monthly_fee_receipts` | `app/loja/mensalidade/[id]/recibo/route.ts` |
| [`public.store_network_comparison`](../../supabase/sql-functions/public/store_network_comparison.sql) | 1 | `202611260410_store_network_comparison_export` | `app/unidades/network-overview.tsx` |
| [`public.store_network_overview`](../../supabase/sql-functions/public/store_network_overview.sql) | 1 | `202611250277_network_overview` | `app/unidades/network-overview.tsx` |
| [`public.store_network_pending`](../../supabase/sql-functions/public/store_network_pending.sql) | 1 | `202611280512_network_pending` | `app/unidades/equipe/page.tsx`, `app/unidades/page.tsx`, `app/unidades/pendencias/page.tsx` |
| [`public.store_onboarding_status`](../../supabase/sql-functions/public/store_onboarding_status.sql) | 1 | `202611260390_store_onboarding_payout_gate` | `app/loja/perfil/onboarding-card.tsx`, `lib/store/load-home.ts` |
| [`public.store_pending_actions`](../../supabase/sql-functions/public/store_pending_actions.sql) | 1 | `202611040081_store_wave` | `lib/nav-counts.ts` |
| [`public.store_portfolio_health`](../../supabase/sql-functions/public/store_portfolio_health.sql) | 3 | `202611260301_application_approval_expiry` | — |
| [`public.store_portfolio_history`](../../supabase/sql-functions/public/store_portfolio_history.sql) | 1 | `202611260453_store_portfolio_history` | `lib/store/portfolio-history.ts` |
| [`public.store_reporting_team`](../../supabase/sql-functions/public/store_reporting_team.sql) | 1 | `202611260430_store_reporting_team` | `app/actions/store-tools.ts`, `app/loja/desempenho/exportar/route.ts`, `app/loja/desempenho/page.tsx` +1 |
| [`public.store_signup_invite_status`](../../supabase/sql-functions/public/store_signup_invite_status.sql) | 3 | `202611170201_branch_store_commerce_invites` | `app/actions/store-signup.ts` |
| [`public.store_signup_public_status`](../../supabase/sql-functions/public/store_signup_public_status.sql) | 1 | `202611100150_store_signup_tracking` | — |
| [`public.store_team_is_centralized`](../../supabase/sql-functions/public/store_team_is_centralized.sql) | 1 | `202611250274_store_network_access` | `app/actions/team.ts`, `app/loja/equipe/page.tsx` |
| [`public.store_team_performance`](../../supabase/sql-functions/public/store_team_performance.sql) | 4 | `202611260430_store_reporting_team` | `app/loja/desempenho/exportar/route.ts`, `app/loja/desempenho/page.tsx` |
| [`public.store_terms_branch_sources`](../../supabase/sql-functions/public/store_terms_branch_sources.sql) | 1 | `202611260367_store_terms_branch_offers` | `app/actions/store-terms-branch.ts`, `app/operador/configuracoes/contratos-loja/filiais/page.tsx` |
| [`public.store_terms_closure_context`](../../supabase/sql-functions/public/store_terms_closure_context.sql) | 2 | `202611260369_review_store_terms_closure` | `app/loja/contratos/page.tsx` |
| [`public.store_terms_evidence_for_pdf`](../../supabase/sql-functions/public/store_terms_evidence_for_pdf.sql) | 2 | `202611260334_store_terms_pdf_copy` | `app/api/contratos-loja/[id]/route.ts` |
| [`public.store_terms_matrix_history`](../../supabase/sql-functions/public/store_terms_matrix_history.sql) | 3 | `202611260368_early_store_terms_acceptance` | `app/loja/contratos/page.tsx` |
| [`public.store_terms_publication_ready`](../../supabase/sql-functions/public/store_terms_publication_ready.sql) | 1 | `202611260326_store_terms_publication` | `app/operador/configuracoes/contratos-loja/page.tsx` |
| [`public.store_terms_release_sources`](../../supabase/sql-functions/public/store_terms_release_sources.sql) | 1 | `202611260360_store_terms_release_sources` | `app/actions/store-terms-publication.ts`, `app/operador/configuracoes/contratos-loja/page.tsx` |
| [`public.store_terms_required`](../../supabase/sql-functions/public/store_terms_required.sql) | 1 | `202611260328_require_current_store_terms` | `app/inicio/page.tsx`, `app/loja/layout.tsx`, `app/loja/solicitacoes/nova/page.tsx` |
| [`public.store_terms_signing_context`](../../supabase/sql-functions/public/store_terms_signing_context.sql) | 2 | `202611260360_store_terms_release_sources` | `app/actions/store-terms-signing.ts`, `app/inicio/page.tsx`, `app/loja/contratos/page.tsx` |
| [`public.store_unit_goals`](../../supabase/sql-functions/public/store_unit_goals.sql) | 1 | `202611260454_store_unit_goals` | `lib/store/unit-goals.ts` |
| [`public.store_update_interest`](../../supabase/sql-functions/public/store_update_interest.sql) | 2 | `202611250275_store_staff_capabilities` | `app/actions/store-modules.ts` |
| [`public.stores_health`](../../supabase/sql-functions/public/stores_health.sql) | 2 | `202611260301_application_approval_expiry` | `app/operador/saude-lojas/page.tsx` |
| [`public.submit_matrix_branch_signup`](../../supabase/sql-functions/public/submit_matrix_branch_signup.sql) | 1 | `202611260412_matrix_branch_requests` | — |
| [`public.submit_store_signup`](../../supabase/sql-functions/public/submit_store_signup.sql) | 4 | `202611170201_branch_store_commerce_invites` | `app/actions/store-signup.ts` |
| [`public.submit_store_signup_public`](../../supabase/sql-functions/public/submit_store_signup_public.sql) | 3 | `202611050111_store_signup_upload_reservations` | `app/actions/store-signup.ts` |
| [`public.submit_store_terms_representation`](../../supabase/sql-functions/public/submit_store_terms_representation.sql) | 1 | `202611260330_store_terms_representation` | `app/actions/store-terms-representation.ts` |
| [`public.submit_unit_signup`](../../supabase/sql-functions/public/submit_unit_signup.sql) | 1 | `202611130186_multiple_units` | — |
| [`public.unit_staff_scope`](../../supabase/sql-functions/public/unit_staff_scope.sql) | 1 | `202611130189_unit_overview_team` | `app/loja/equipe/page.tsx` |
| [`public.unit_team_candidates`](../../supabase/sql-functions/public/unit_team_candidates.sql) | 1 | `202611130189_unit_overview_team` | `app/loja/equipe/page.tsx` |
| [`public.update_store_registration`](../../supabase/sql-functions/public/update_store_registration.sql) | 1 | `202611010032_store_full_registration` | `app/actions/store-registration.ts` |
| [`public.withdraw_store_terms_publication`](../../supabase/sql-functions/public/withdraw_store_terms_publication.sql) | 1 | `202611260326_store_terms_publication` | `app/actions/store-terms-publication.ts` |

## Relatórios e indicadores

| Função | Versões | Última migration | Chamada pelo app |
|---|---:|---|---|
| [`private.operator_portfolio_bucket`](../../supabase/sql-functions/private/operator_portfolio_bucket.sql) | 1 | `202611260456_operator_provision_policy` | — |
| [`private.operator_portfolio_items`](../../supabase/sql-functions/private/operator_portfolio_items.sql) | 1 | `202611260456_operator_provision_policy` | — |
| [`private.record_data_export`](../../supabase/sql-functions/private/record_data_export.sql) | — | — | `lib/csv.ts` |
| [`private.record_previous_data_export`](../../supabase/sql-functions/private/record_previous_data_export.sql) | — | — | — |
| [`public.capture_operator_portfolio_months`](../../supabase/sql-functions/public/capture_operator_portfolio_months.sql) | 1 | `202611260457_operator_portfolio_roll_rate` | `app/api/cron/retencao/route.ts` |
| [`public.claim_monthly_report`](../../supabase/sql-functions/public/claim_monthly_report.sql) | 2 | `202611060124_delivery_completion` | — |
| [`public.claim_monthly_report_batch`](../../supabase/sql-functions/public/claim_monthly_report_batch.sql) | 3 | `202611280496_monthly_report_queue_health` | `app/api/cron/resumos/route.ts` |
| [`public.commercial_funnel`](../../supabase/sql-functions/public/commercial_funnel.sql) | 2 | `202611250275_store_staff_capabilities` | `app/loja/funil-comercial/page.tsx`, `app/operador/funil-comercial/page.tsx` |
| [`public.financial_report`](../../supabase/sql-functions/public/financial_report.sql) | 3 | `202611040071_reverse_manual_payment` | `app/operador/painel/dashboard-view.tsx`, `app/operador/relatorios/exportar/route.ts`, `app/operador/relatorios/page.tsx` |
| [`public.manage_report_preset`](../../supabase/sql-functions/public/manage_report_preset.sql) | 1 | `202611060122_customer_organization_actions` | `app/actions/personal-organization.ts` |
| [`public.module_export`](../../supabase/sql-functions/public/module_export.sql) | 3 | `202611260423_store_aftersale_deadlines` | `lib/module-export-handler.ts` |
| [`public.operator_dashboard`](../../supabase/sql-functions/public/operator_dashboard.sql) | 7 | `202611260301_application_approval_expiry` | `app/operador/painel/dashboard-view.tsx`, `app/operador/painel/exportar/route.ts` |
| [`public.operator_deadline_summary`](../../supabase/sql-functions/public/operator_deadline_summary.sql) | 1 | `202611090144_deadlines_commissions` | `components/operator/admin-deadline-notice.tsx`, `components/operator/deadline-alerts.tsx` |
| [`public.operator_insights`](../../supabase/sql-functions/public/operator_insights.sql) | 3 | `202611260301_application_approval_expiry` | `app/operador/indicadores/page.tsx` |
| [`public.operator_monthly_series`](../../supabase/sql-functions/public/operator_monthly_series.sql) | 2 | `202611260301_application_approval_expiry` | `app/operador/painel/dashboard-view.tsx`, `lib/operator/load-store.ts` |
| [`public.operator_portfolio_report`](../../supabase/sql-functions/public/operator_portfolio_report.sql) | 1 | `202611260456_operator_provision_policy` | `lib/operator/portfolio-report.ts` |
| [`public.operator_portfolio_roll_rate`](../../supabase/sql-functions/public/operator_portfolio_roll_rate.sql) | 1 | `202611260457_operator_portfolio_roll_rate` | `lib/operator/portfolio-roll-rate.ts` |
| [`public.operator_reconciliation_summary`](../../supabase/sql-functions/public/operator_reconciliation_summary.sql) | 2 | `202611260295_uncertain_asaas_charge_recovery` | `app/operador/conciliacao/page.tsx`, `app/operador/painel/dashboard-view.tsx`, `lib/nav-counts.ts` |
| [`public.operator_service_report`](../../supabase/sql-functions/public/operator_service_report.sql) | 1 | `202611270446_operator_service_report` | `app/operador/relatorios/atendimentos/page.tsx` |
| [`public.operator_treasury_summary`](../../supabase/sql-functions/public/operator_treasury_summary.sql) | 2 | `202611110163_advance_totals` | `app/operador/custos/page.tsx`, `app/operador/financeiro/page.tsx`, `app/operador/tesouraria/page.tsx` |
| [`public.record_data_export`](../../supabase/sql-functions/public/record_data_export.sql) | 9 | `202611280485_operator_batch_billing_export_audit` | `lib/csv.ts` |
| [`public.system_health`](../../supabase/sql-functions/public/system_health.sql) | 9 | `202611280496_monthly_report_queue_health` | `app/api/cron/saude/route.ts`, `app/operador/saude/health-view.tsx` |
| [`public.vintage_report`](../../supabase/sql-functions/public/vintage_report.sql) | 1 | `202611010041_operator_panel_features` | — |

## Plataforma, filas e rotinas

| Função | Versões | Última migration | Chamada pelo app |
|---|---:|---|---|
| [`private.apply_confirmed_bulk_import_batch`](../../supabase/sql-functions/private/apply_confirmed_bulk_import_batch.sql) | 1 | `202611270458_store_bulk_import` | — |
| [`private.cet_annual_rate`](../../supabase/sql-functions/private/cet_annual_rate.sql) | 3 | `202611260332_customer_price_commission` | — |
| [`private.effective_monthly_rate`](../../supabase/sql-functions/private/effective_monthly_rate.sql) | 1 | `202611010035_contract_legal_fields` | — |
| [`private.feature_enabled`](../../supabase/sql-functions/private/feature_enabled.sql) | 1 | `202611270436_feature_flags` | — |
| [`private.guard_operator_task_queue`](../../supabase/sql-functions/private/guard_operator_task_queue.sql) | 1 | `202611090136_operator_task_queue` | — |
| [`private.lock_import_metadata`](../../supabase/sql-functions/private/lock_import_metadata.sql) | 1 | `202611260418_import_job_storage` | — |
| [`private.log_platform_settings_change`](../../supabase/sql-functions/private/log_platform_settings_change.sql) | 1 | `202611020054_wave8_compliance_controls` | — |
| [`private.operator_queue_deadline_counts`](../../supabase/sql-functions/private/operator_queue_deadline_counts.sql) | 1 | `202611260429_operator_queue_deadline_alerts` | — |
| [`private.operator_task_queue_data`](../../supabase/sql-functions/private/operator_task_queue_data.sql) | 1 | `202611090141_task_protocols` | — |
| [`private.owned_bulk_import`](../../supabase/sql-functions/private/owned_bulk_import.sql) | 1 | `202611270458_store_bulk_import` | — |
| [`private.queue_operator_alert`](../../supabase/sql-functions/private/queue_operator_alert.sql) | 1 | `202610310013_setup_block_and_operator_whatsapp` | — |
| [`private.rate_text`](../../supabase/sql-functions/private/rate_text.sql) | 2 | `202611130185_unbounded_cet` | — |
| [`private.require_settings_confirmation`](../../supabase/sql-functions/private/require_settings_confirmation.sql) | 1 | `202611260344_dual_financial_settings` | — |
| [`private.revert_platform_settings`](../../supabase/sql-functions/private/revert_platform_settings.sql) | — | — | `app/actions/settings-revert.ts` |
| [`public.approve_financial_settings`](../../supabase/sql-functions/public/approve_financial_settings.sql) | 2 | `202611260380_platform_tariff_vigency` | `app/actions/settings-revert.ts` |
| [`public.cancel_due_channel_jobs`](../../supabase/sql-functions/public/cancel_due_channel_jobs.sql) | 1 | `202610310014_whatsapp_offline_handling` | `app/api/cron/notificacoes/route.ts` |
| [`public.claim_marketing_material_cleanup`](../../supabase/sql-functions/public/claim_marketing_material_cleanup.sql) | 1 | `202611060121_admin_management_actions` | `app/actions/admin-management.ts` |
| [`public.claim_monthly_delivery`](../../supabase/sql-functions/public/claim_monthly_delivery.sql) | 1 | `202611060124_delivery_completion` | — |
| [`public.claim_operator_alerts`](../../supabase/sql-functions/public/claim_operator_alerts.sql) | 2 | `202610310015_audit_fixes` | `app/api/cron/notificacoes/route.ts` |
| [`public.claim_promise_deliveries`](../../supabase/sql-functions/public/claim_promise_deliveries.sql) | 3 | `202611260375_automatic_collection_calendar` | `app/api/cron/notificacoes/route.ts` |
| [`public.claim_promise_reminders`](../../supabase/sql-functions/public/claim_promise_reminders.sql) | 2 | `202611060124_delivery_completion` | — |
| [`public.edit_holiday`](../../supabase/sql-functions/public/edit_holiday.sql) | 1 | `202611060121_admin_management_actions` | `app/actions/admin-management.ts` |
| [`public.finish_marketing_material_cleanup`](../../supabase/sql-functions/public/finish_marketing_material_cleanup.sql) | 1 | `202611060121_admin_management_actions` | `app/actions/admin-management.ts` |
| [`public.operator_analysis_queue`](../../supabase/sql-functions/public/operator_analysis_queue.sql) | 2 | `202612220558_online_form_application_conversion` | `lib/operator/load-queue.ts` |
| [`public.operator_queue_deadline_alerts`](../../supabase/sql-functions/public/operator_queue_deadline_alerts.sql) | 1 | `202611260429_operator_queue_deadline_alerts` | `app/operador/equipe/cobranca/page.tsx` |
| [`public.operator_set_feature_flag`](../../supabase/sql-functions/public/operator_set_feature_flag.sql) | 2 | `202611270447_product_draft_abandonments` | `app/actions/feature-flags.ts` |
| [`public.operator_settings_history`](../../supabase/sql-functions/public/operator_settings_history.sql) | 1 | `202611260372_operator_settings_history` | `app/operador/configuracoes/historico/page.tsx` |
| [`public.operator_task_queue`](../../supabase/sql-functions/public/operator_task_queue.sql) | 2 | `202611090141_task_protocols` | `app/operador/pendencias/page.tsx` |
| [`public.operator_task_queue_case`](../../supabase/sql-functions/public/operator_task_queue_case.sql) | 1 | `202611090141_task_protocols` | `app/operador/pendencias/page.tsx` |
| [`public.operator_task_queue_complete`](../../supabase/sql-functions/public/operator_task_queue_complete.sql) | 1 | `202611090136_operator_task_queue` | `app/actions/operator-task-queue.ts` |
| [`public.operator_task_queue_save`](../../supabase/sql-functions/public/operator_task_queue_save.sql) | 1 | `202611090136_operator_task_queue` | `app/actions/operator-task-queue.ts` |
| [`public.operator_task_queue_save_linked`](../../supabase/sql-functions/public/operator_task_queue_save_linked.sql) | 1 | `202611090141_task_protocols` | `app/actions/operator-task-queue.ts` |
| [`public.pending_financial_setting_approvals`](../../supabase/sql-functions/public/pending_financial_setting_approvals.sql) | 1 | `202611260344_dual_financial_settings` | `app/operador/financeiro/aprovacoes/page.tsx` |
| [`public.public_simulation_rates`](../../supabase/sql-functions/public/public_simulation_rates.sql) | 2 | `202611260386_public_simulation_limits` | `app/loja/etiquetas/page.tsx` |
| [`public.purge_expired_import_rows`](../../supabase/sql-functions/public/purge_expired_import_rows.sql) | 1 | `202611260418_import_job_storage` | `lib/retention/worker.ts` |
| [`public.record_heartbeat`](../../supabase/sql-functions/public/record_heartbeat.sql) | 2 | `202611010029_panel_improvements` | `app/api/cron/analise-ia/route.ts`, `app/api/cron/asaas-webhooks/route.ts`, `app/api/cron/boletos/route.ts` +11 |
| [`public.revert_platform_settings`](../../supabase/sql-functions/public/revert_platform_settings.sql) | 5 | `202611260380_platform_tariff_vigency` | `app/actions/settings-revert.ts` |
| [`public.set_default_addon_rate`](../../supabase/sql-functions/public/set_default_addon_rate.sql) | 4 | `202611260344_dual_financial_settings` | — |
| [`public.set_queue_pause`](../../supabase/sql-functions/public/set_queue_pause.sql) | 1 | `202611010044_wave2_improvements` | `app/actions/wave2.ts` |
| [`public.set_referral_settings`](../../supabase/sql-functions/public/set_referral_settings.sql) | 1 | `202611040079_customer_referrals` | `app/actions/referrals.ts` |

## Outros

| Função | Versões | Última migration | Chamada pelo app |
|---|---:|---|---|
| [`private.accept_operational_delivery`](../../supabase/sql-functions/private/accept_operational_delivery.sql) | 2 | `202611260353_sale_link_delivery_idempotency` | — |
| [`private.assert_active_operator`](../../supabase/sql-functions/private/assert_active_operator.sql) | 1 | `202611120167_operator_workflow` | — |
| [`private.before_reminder_days`](../../supabase/sql-functions/private/before_reminder_days.sql) | 1 | `202611290518_collection_ladder_eve` | — |
| [`private.brl`](../../supabase/sql-functions/private/brl.sql) | 1 | `202611010027_contract_money_format` | — |
| [`private.bundle_quote`](../../supabase/sql-functions/private/bundle_quote.sql) | 4 | `202611260322_sale_contract_late_rates` | — |
| [`private.case_followup_balance`](../../supabase/sql-functions/private/case_followup_balance.sql) | 2 | `202611260322_sale_contract_late_rates` | — |
| [`private.crm_can_manage`](../../supabase/sql-functions/private/crm_can_manage.sql) | 1 | `202611060119_crm_management_actions` | — |
| [`private.guard_dual_approved_destination`](../../supabase/sql-functions/private/guard_dual_approved_destination.sql) | 1 | `202611260337_preserve_approved_payout_destination` | — |
| [`private.guard_operator_task_protocol`](../../supabase/sql-functions/private/guard_operator_task_protocol.sql) | 1 | `202611090141_task_protocols` | — |
| [`private.guard_retained_storage_path`](../../supabase/sql-functions/private/guard_retained_storage_path.sql) | 1 | `202611060127_document_retention` | — |
| [`private.is_operator`](../../supabase/sql-functions/private/is_operator.sql) | 2 | `202611010019_mfa_enforcement` | — |
| [`private.mark_entry_paid_before_dual`](../../supabase/sql-functions/private/mark_entry_paid_before_dual.sql) | — | — | — |
| [`private.notify_operator_admins`](../../supabase/sql-functions/private/notify_operator_admins.sql) | 1 | `202611020054_wave8_compliance_controls` | — |
| [`private.notify_operators`](../../supabase/sql-functions/private/notify_operators.sql) | 2 | `202611260405_payout_disputes` | — |
| [`private.open_financed_principal`](../../supabase/sql-functions/private/open_financed_principal.sql) | 1 | `202611260315_store_credit_portfolio` | — |
| [`private.operational_delivery_due`](../../supabase/sql-functions/private/operational_delivery_due.sql) | 1 | `202611060124_delivery_completion` | — |
| [`private.operator_function_can`](../../supabase/sql-functions/private/operator_function_can.sql) | 1 | `202611260463_scoped_operator_memberships` | — |
| [`private.operator_protocol_context`](../../supabase/sql-functions/private/operator_protocol_context.sql) | 1 | `202611090141_task_protocols` | — |
| [`private.pct`](../../supabase/sql-functions/private/pct.sql) | 1 | `202611010027_contract_money_format` | — |
| [`private.portal_view_before_proof_gate`](../../supabase/sql-functions/private/portal_view_before_proof_gate.sql) | 1 | `202611260322_sale_contract_late_rates` | — |
| [`private.qualify_referral`](../../supabase/sql-functions/private/qualify_referral.sql) | 1 | `202611040079_customer_referrals` | — |
| [`private.reconciliation_items`](../../supabase/sql-functions/private/reconciliation_items.sql) | 8 | `202611260341_asaas_refund_reconciliation` | — |
| [`private.reconciliation_target`](../../supabase/sql-functions/private/reconciliation_target.sql) | 1 | `202611060123_payment_completion` | — |
| [`private.reserve_operational_delivery`](../../supabase/sql-functions/private/reserve_operational_delivery.sql) | 1 | `202611060124_delivery_completion` | — |
| [`private.same_owner`](../../supabase/sql-functions/private/same_owner.sql) | 1 | `202611130186_multiple_units` | — |
| [`private.set_auto_approval`](../../supabase/sql-functions/private/set_auto_approval.sql) | — | — | `app/actions/flow.ts` |
| [`private.settle_entry`](../../supabase/sql-functions/private/settle_entry.sql) | 3 | `202611040071_reverse_manual_payment` | — |
| [`private.snapshot_company_buyer`](../../supabase/sql-functions/private/snapshot_company_buyer.sql) | 1 | `202611250271_company_buyer` | — |
| [`private.touch_updated_at`](../../supabase/sql-functions/private/touch_updated_at.sql) | 1 | `202611300528_store_api_change_feed` | — |
| [`private.valid_cnpj`](../../supabase/sql-functions/private/valid_cnpj.sql) | 2 | `202611030061_alphanumeric_cnpj` | — |
| [`private.validate_company_buyer`](../../supabase/sql-functions/private/validate_company_buyer.sql) | 1 | `202611250271_company_buyer` | — |
| [`public.analysis_time_now`](../../supabase/sql-functions/public/analysis_time_now.sql) | 1 | `202611040091_ux_store` | `components/store/analysis-time.tsx` |
| [`public.analyst_stats`](../../supabase/sql-functions/public/analyst_stats.sql) | 1 | `202611010044_wave2_improvements` | `app/operador/indicadores/page.tsx`, `lib/operator/load-queue.ts` |
| [`public.assign_operator`](../../supabase/sql-functions/public/assign_operator.sql) | 2 | `202611260313_operator_finance_access_step_up` | `app/actions/operator-team.ts` |
| [`public.begin_marketing_material_deletion`](../../supabase/sql-functions/public/begin_marketing_material_deletion.sql) | 1 | `202611060121_admin_management_actions` | `app/actions/admin-management.ts` |
| [`public.begin_operational_delivery`](../../supabase/sql-functions/public/begin_operational_delivery.sql) | 1 | `202611060124_delivery_completion` | `lib/messages/operational.ts` |
| [`public.case_followup_decide`](../../supabase/sql-functions/public/case_followup_decide.sql) | 1 | `202611090132_case_followup` | `app/actions/case-followup.ts` |
| [`public.case_followup_history`](../../supabase/sql-functions/public/case_followup_history.sql) | 1 | `202611090132_case_followup` | `app/operador/pos-venda/page.tsx` |
| [`public.case_followup_record`](../../supabase/sql-functions/public/case_followup_record.sql) | 1 | `202611090132_case_followup` | `app/actions/case-followup.ts` |
| [`public.close_due_promises`](../../supabase/sql-functions/public/close_due_promises.sql) | 1 | `202611040094_ux_payments` | `app/api/cron/notificacoes/route.ts` |
| [`public.complete_reconciliation_link`](../../supabase/sql-functions/public/complete_reconciliation_link.sql) | 1 | `202611060123_payment_completion` | `app/actions/reconciliation-resolution.ts` |
| [`public.configure_operator_provision`](../../supabase/sql-functions/public/configure_operator_provision.sql) | 1 | `202611260456_operator_provision_policy` | `app/actions/provision.ts` |
| [`public.coordinator_save_seller`](../../supabase/sql-functions/public/coordinator_save_seller.sql) | 1 | `202611030060_field_team_coordinator` | `app/actions/field.ts` |
| [`public.create_portal_link`](../../supabase/sql-functions/public/create_portal_link.sql) | 5 | `202611250275_store_staff_capabilities` | `app/actions/portal.ts`, `app/actions/ux-wave.ts` |
| [`public.edit_marketing_material`](../../supabase/sql-functions/public/edit_marketing_material.sql) | 1 | `202611060121_admin_management_actions` | `app/actions/admin-management.ts` |
| [`public.ensure_monthly_deliveries`](../../supabase/sql-functions/public/ensure_monthly_deliveries.sql) | 1 | `202611060124_delivery_completion` | — |
| [`public.expire_operational_deliveries`](../../supabase/sql-functions/public/expire_operational_deliveries.sql) | 1 | `202611060124_delivery_completion` | `app/api/cron/notificacoes/route.ts` |
| [`public.expire_operator_alerts`](../../supabase/sql-functions/public/expire_operator_alerts.sql) | 1 | `202610310014_whatsapp_offline_handling` | `app/api/cron/notificacoes/route.ts` |
| [`public.finish_operational_delivery`](../../supabase/sql-functions/public/finish_operational_delivery.sql) | 1 | `202611060124_delivery_completion` | `lib/messages/operational.ts` |
| [`public.finish_operator_alert`](../../supabase/sql-functions/public/finish_operator_alert.sql) | 1 | `202610310013_setup_block_and_operator_whatsapp` | `app/api/cron/notificacoes/route.ts` |
| [`public.inspect_reconciliation_link`](../../supabase/sql-functions/public/inspect_reconciliation_link.sql) | 2 | `202611260320_reconciliation_step_up` | `app/actions/reconciliation-resolution.ts` |
| [`public.mark_entry_paid`](../../supabase/sql-functions/public/mark_entry_paid.sql) | 5 | `202611260343_dual_manual_payment_writeoff` | `app/actions/payments.ts` |
| [`public.monthly_closing`](../../supabase/sql-functions/public/monthly_closing.sql) | 3 | `202611260342_asaas_refund_monthly_closing` | `app/operador/fechamento/exportar/route.ts`, `app/operador/fechamento/page.tsx` |
| [`public.notify_broken_promises`](../../supabase/sql-functions/public/notify_broken_promises.sql) | 1 | `202611010033_requested_docs_receipts_upload_verify` | `app/api/cron/notificacoes/route.ts` |
| [`public.notify_due_tasks`](../../supabase/sql-functions/public/notify_due_tasks.sql) | 3 | `202611120167_operator_workflow` | `app/api/cron/notificacoes/route.ts` |
| [`public.notify_expiring_approvals`](../../supabase/sql-functions/public/notify_expiring_approvals.sql) | 1 | `202611010043_wave1_improvements` | `app/api/cron/notificacoes/route.ts` |
| [`public.operator_alert_phones`](../../supabase/sql-functions/public/operator_alert_phones.sql) | 1 | `202610310013_setup_block_and_operator_whatsapp` | `app/actions/whatsapp.ts`, `app/api/cron/notificacoes/route.ts`, `app/api/cron/saude/route.ts` +1 |
| [`public.operator_cash_forecast`](../../supabase/sql-functions/public/operator_cash_forecast.sql) | 1 | `202611010048_wave4_improvements` | `app/operador/tesouraria/page.tsx` |
| [`public.operator_function_profile`](../../supabase/sql-functions/public/operator_function_profile.sql) | 1 | `202611260463_scoped_operator_memberships` | `lib/auth/access.ts` |
| [`public.operator_receipt_components`](../../supabase/sql-functions/public/operator_receipt_components.sql) | 1 | `202611260458_operator_receipt_components` | `lib/operator/receipt-components.ts` |
| [`public.operator_reconciliation`](../../supabase/sql-functions/public/operator_reconciliation.sql) | 1 | `202611040084_operator_wave` | `app/operador/caixa/inbox-view.tsx` |
| [`public.operator_reconciliation_page`](../../supabase/sql-functions/public/operator_reconciliation_page.sql) | 2 | `202611260295_uncertain_asaas_charge_recovery` | `app/operador/conciliacao/exportar/route.ts`, `app/operador/conciliacao/page.tsx` |
| [`public.operator_referrals`](../../supabase/sql-functions/public/operator_referrals.sql) | 2 | `202611260469_operator_cpf_export_boundary` | `app/operador/indicacoes/exportar/route.ts`, `app/operador/indicacoes/page.tsx` |
| [`public.operator_treasury_horizons`](../../supabase/sql-functions/public/operator_treasury_horizons.sql) | 2 | `202611280504_advance_payout_schedule` | `lib/operator/treasury-horizons.ts` |
| [`public.passkey_lookup`](../../supabase/sql-functions/public/passkey_lookup.sql) | 1 | `202611010051_profiles_branches_passkeys` | `app/api/cliente/biometria/route.ts` |
| [`public.pay_link_bundle`](../../supabase/sql-functions/public/pay_link_bundle.sql) | 1 | `202611040094_ux_payments` | — |
| [`public.pay_link_receipts`](../../supabase/sql-functions/public/pay_link_receipts.sql) | 2 | `202611280506_collection_live_payment_links` | — |
| [`public.pay_link_view`](../../supabase/sql-functions/public/pay_link_view.sql) | 3 | `202611260322_sale_contract_late_rates` | — |
| [`public.pending_ledger_approvals`](../../supabase/sql-functions/public/pending_ledger_approvals.sql) | 2 | `202611260343_dual_manual_payment_writeoff` | `app/operador/financeiro/aprovacoes/page.tsx` |
| [`public.portal_view`](../../supabase/sql-functions/public/portal_view.sql) | 9 | `202611220243_installment_contract_consent_payments` | — |
| [`public.public_legal_info`](../../supabase/sql-functions/public/public_legal_info.sql) | 2 | `202611260388_public_company_address` | — |
| [`public.public_referral_name`](../../supabase/sql-functions/public/public_referral_name.sql) | 1 | `202611040079_customer_referrals` | — |
| [`public.public_referral_program`](../../supabase/sql-functions/public/public_referral_program.sql) | 1 | `202611040079_customer_referrals` | — |
| [`public.publish_marketing_material`](../../supabase/sql-functions/public/publish_marketing_material.sql) | 2 | `202611010050_wave6_improvements` | `app/actions/materials.ts` |
| [`public.publish_optical_material_batch`](../../supabase/sql-functions/public/publish_optical_material_batch.sql) | 1 | `202611150196_publish_optical_material_batch` | `app/actions/materials.ts` |
| [`public.record_external_reconciliation`](../../supabase/sql-functions/public/record_external_reconciliation.sql) | 2 | `202611260320_reconciliation_step_up` | `app/actions/reconciliation-resolution.ts` |
| [`public.record_referral`](../../supabase/sql-functions/public/record_referral.sql) | 1 | `202611040079_customer_referrals` | `app/api/ficha/[slug]/route.ts` |
| [`public.reserve_marketing_material_replacement`](../../supabase/sql-functions/public/reserve_marketing_material_replacement.sql) | 1 | `202611060121_admin_management_actions` | `app/actions/admin-management.ts` |
| [`public.resolve_operational_delivery`](../../supabase/sql-functions/public/resolve_operational_delivery.sql) | 1 | `202611060124_delivery_completion` | `app/actions/delivery-recovery.ts` |
| [`public.revoke_portal_links`](../../supabase/sql-functions/public/revoke_portal_links.sql) | 3 | `202611250275_store_staff_capabilities` | `app/actions/portal.ts` |
| [`public.risk_concentration`](../../supabase/sql-functions/public/risk_concentration.sql) | 1 | `202611010046_wave3_improvements` | `app/operador/indicadores/page.tsx` |
| [`public.save_declared_expenses`](../../supabase/sql-functions/public/save_declared_expenses.sql) | 2 | `202611250275_store_staff_capabilities` | — |
| [`public.save_operator_expense`](../../supabase/sql-functions/public/save_operator_expense.sql) | 1 | `202611090129_operator_modules` | `app/actions/operator-modules.ts` |
| [`public.set_approval_validity`](../../supabase/sql-functions/public/set_approval_validity.sql) | 2 | `202611260317_credit_policy_step_up` | `app/actions/flow.ts` |
| [`public.set_auto_approval`](../../supabase/sql-functions/public/set_auto_approval.sql) | 3 | `202611260344_dual_financial_settings` | `app/actions/flow.ts` |
| [`public.set_auto_assign`](../../supabase/sql-functions/public/set_auto_assign.sql) | 1 | `202611120168_credit_workflow` | `app/actions/credit-queue.ts` |
| [`public.set_member_display_name`](../../supabase/sql-functions/public/set_member_display_name.sql) | 2 | `202611210226_primary_store_team_admin` | `app/actions/team.ts` |
| [`public.set_operator_alert_phones`](../../supabase/sql-functions/public/set_operator_alert_phones.sql) | 2 | `202611010025_operator_roles` | `app/actions/whatsapp.ts` |
| [`public.set_referral_status`](../../supabase/sql-functions/public/set_referral_status.sql) | 1 | `202611040079_customer_referrals` | `app/actions/referrals.ts` |
| [`public.set_response_target`](../../supabase/sql-functions/public/set_response_target.sql) | 1 | `202611010041_operator_panel_features` | `app/actions/operator-tools.ts` |
| [`public.set_service_hours`](../../supabase/sql-functions/public/set_service_hours.sql) | 3 | `202611260305_mandatory_operator_mfa` | `app/actions/improvements.ts` |
