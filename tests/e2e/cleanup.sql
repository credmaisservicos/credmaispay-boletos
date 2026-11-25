-- Removes QA stores (loja-teste-qa*/loja-sandbox-asaas-*) and QA users (qa-*@example.com) with their data.
create temp table qa_stores as select id from public.stores where slug like 'loja-teste-qa%' or slug like 'loja-sandbox-asaas-%';
create temp table qa_users as select id from auth.users where email like 'qa-%@example.com';
update public.platform_settings
set updated_by = (select m.user_id from public.user_memberships m where m.role = 'operator' and m.active and m.user_id not in (select id from qa_users) order by m.created_at limit 1)
where updated_by in (select id from qa_users);
delete from public.store_credit_ledger where store_id in (select id from qa_stores) or created_by in (select id from qa_users);
delete from private.bureau_consultation_requests where actor_id in (select id from qa_users)
  or consultation_id in (select id from public.bureau_consultations where store_id in (select id from qa_stores) or requested_by in (select id from qa_users));
delete from public.bureau_consultations where store_id in (select id from qa_stores) or requested_by in (select id from qa_users)
  or application_id in (select id from public.applications where store_id in (select id from qa_stores));
delete from public.store_credit_topups where store_id in (select id from qa_stores);
delete from public.store_credit_balances where store_id in (select id from qa_stores);
delete from public.field_commissions where agent_id in (select id from qa_users) or sale_id in (select id from public.sales where store_id in (select id from qa_stores));
-- Field-team opportunities of QA agents or QA stores (children first: contact events and application links).
create temp table qa_field_opportunities as select id from public.field_opportunities
  where team_id in (select id from qa_users) or owner_id in (select id from qa_users) or store_slug like 'loja-teste-qa%' or store_slug like 'loja-sandbox-asaas-%'
  or pre_application_id in (select id from public.pre_applications where store_id in (select id from qa_stores)) or application_id in (select id from public.applications where store_id in (select id from qa_stores));
delete from public.field_contact_events where opportunity_id in (select id from qa_field_opportunities);
delete from public.field_opportunity_applications where opportunity_id in (select id from qa_field_opportunities) or application_id in (select id from public.applications where store_id in (select id from qa_stores));
delete from public.field_opportunities where id in (select id from qa_field_opportunities);
delete from public.field_monthly_goals where team_id in (select id from qa_users) or seller_id in (select id from qa_users);
update public.applications set field_agent_id = null where field_agent_id in (select id from qa_users);
update public.pre_applications set field_agent_id = null where field_agent_id in (select id from qa_users);
delete from public.field_agents where user_id in (select id from qa_users) and kind = 'seller';
delete from public.field_agents where user_id in (select id from qa_users);
delete from public.customer_portal_links where store_id in (select id from qa_stores);
delete from public.collection_contacts where store_id in (select id from qa_stores);
delete from public.operator_tasks where created_by in (select id from qa_users) or application_id in (select id from public.applications where store_id in (select id from qa_stores));
delete from public.store_page_visits where store_id in (select id from qa_stores);
delete from public.staff_terms where store_id in (select id from qa_stores);
delete from public.store_training where store_id in (select id from qa_stores);
delete from public.store_nps where store_id in (select id from qa_stores);
delete from public.store_onboarding where store_id in (select id from qa_stores);
delete from public.monthly_reports_sent where scope in (select 'store:' || id from qa_stores);
delete from public.customer_references where store_id in (select id from qa_stores) or created_by in (select id from qa_users);
delete from public.customer_announcements where created_by in (select id from qa_users);
delete from public.store_customer_notes where store_id in (select id from qa_stores);
delete from public.store_customer_tags where store_id in (select id from qa_stores);
delete from public.store_board_posts where store_id in (select id from qa_stores);
delete from public.sale_deliveries where store_id in (select id from qa_stores);
delete from public.agreement_proposals where store_id in (select id from qa_stores) or created_by in (select id from qa_users);
delete from public.customer_ratings where store_id in (select id from qa_stores);
delete from public.contract_reminders where sale_id in (select id from public.sales where store_id in (select id from qa_stores));
delete from public.operator_customer_notes where created_by in (select id from qa_users);
delete from public.contact_optouts where created_by in (select id from qa_users);
delete from public.store_goals where store_id in (select id from qa_stores);
delete from public.approval_reminders where application_id in (select id from public.applications where store_id in (select id from qa_stores));
delete from public.marketing_materials where created_by in (select id from qa_users);
delete from public.sale_signatures where store_id in (select id from qa_stores);
delete from public.reply_templates where created_by in (select id from qa_users);
delete from public.lgpd_requests where created_by in (select id from qa_users);
delete from public.security_events where actor_id in (select id from qa_users) or target_user_id in (select id from qa_users) or store_id in (select id from qa_stores);
delete from public.cpf_identity_links where created_by in (select id from qa_users);
delete from public.store_announcement_reads where user_id in (select id from qa_users) or store_id in (select id from qa_stores);
delete from public.store_announcements where created_by in (select id from qa_users) or store_id in (select id from qa_stores);
-- Store modules, payments and customer requests of QA stores; every one of them blocks the store, sale or application delete.
delete from public.document_retention_jobs where store_id in (select id from qa_stores) or application_id in (select id from public.applications where store_id in (select id from qa_stores));
create temp table qa_requests as select id from public.customer_requests where store_id in (select id from qa_stores) or sale_id in (select id from public.sales where store_id in (select id from qa_stores));
update public.operator_tasks set customer_request_id = null where customer_request_id in (select id from qa_requests);
delete from public.case_followup_decisions where request_id in (select request_id from public.customer_renegotiation_requests where request_id in (select id from qa_requests) or sale_id in (select id from public.sales where store_id in (select id from qa_stores)));
delete from public.customer_renegotiation_requests where request_id in (select id from qa_requests) or sale_id in (select id from public.sales where store_id in (select id from qa_stores));
-- Requests, their events and attachments have retention guard triggers; QA rows only. Replica also skips FK cascades, so children go first.
set local session_replication_role = replica;
delete from public.customer_request_attachments where request_id in (select id from qa_requests);
delete from public.customer_request_events where request_id in (select id from qa_requests);
delete from public.customer_requests where id in (select id from qa_requests);
set local session_replication_role = origin;
delete from public.referrals where store_id in (select id from qa_stores);
update public.operator_tasks set aftersale_event_id = null where aftersale_event_id in (select id from public.store_aftersale_events where store_id in (select id from qa_stores));
delete from public.case_followup_updates where event_id in (select id from public.store_aftersale_events where store_id in (select id from qa_stores));
delete from public.store_aftersale_events where store_id in (select id from qa_stores);
delete from public.store_agenda_contacts where store_id in (select id from qa_stores);
delete from public.store_quotations where store_id in (select id from qa_stores);
delete from public.customer_purchase_interests where store_id in (select id from qa_stores);
delete from public.store_saved_filters where store_id in (select id from qa_stores);
delete from public.sale_payoffs where store_id in (select id from qa_stores);
delete from public.payment_links where store_id in (select id from qa_stores);
delete from public.installment_bundles where store_id in (select id from qa_stores);
delete from public.pix_automatic_authorizations where store_id in (select id from qa_stores) or sale_id in (select id from public.sales where store_id in (select id from qa_stores));
delete from public.store_payout_notices where store_id in (select id from qa_stores);
delete from public.store_fee_warnings where store_id in (select id from qa_stores);
delete from public.document_ai_prechecks where store_id in (select id from qa_stores);
delete from public.application_ai_reviews where store_id in (select id from qa_stores);
delete from public.asaas_receipts where operation_id in (select id from public.asaas_operations where store_id in (select id from qa_stores));
delete from public.asaas_operations where store_id in (select id from qa_stores);
delete from public.operational_deliveries where store_id in (select id from qa_stores) or scope in (select 'store:' || id from qa_stores);
delete from public.push_subscriptions where store_id in (select id from qa_stores) or user_id in (select id from qa_users);
delete from public.customer_contact_changes where customer_id in (select id from public.customers where store_id in (select id from qa_stores));
delete from public.pre_applications where store_id in (select id from qa_stores);
delete from public.application_messages where store_id in (select id from qa_stores);
delete from public.sale_cancellation_requests where store_id in (select id from qa_stores);
delete from public.upload_sessions where store_id in (select id from qa_stores);
delete from public.customer_verifications where store_id in (select id from qa_stores);
delete from public.payment_receipts where store_id in (select id from qa_stores);
delete from public.application_assignments where store_id in (select id from qa_stores);
delete from public.application_checklists where store_id in (select id from qa_stores);
delete from public.application_notes where store_id in (select id from qa_stores);
delete from public.application_ratings where store_id in (select id from qa_stores);
delete from public.document_reviews where store_id in (select id from qa_stores);
delete from public.store_controls where store_id in (select id from qa_stores);
delete from public.cpf_credit_limits where set_by in (select id from qa_users);
delete from public.support_tickets where store_id in (select id from qa_stores);
delete from public.cpf_restrictions where created_by in (select id from qa_users) or removed_by in (select id from qa_users);
delete from public.message_templates where updated_by in (select id from qa_users);
alter table public.sale_contracts disable trigger sale_contracts_immutable;
delete from public.sale_contracts where store_id in (select id from qa_stores);
alter table public.sale_contracts enable trigger sale_contracts_immutable;
delete from public.contract_templates where created_by in (select id from qa_users);
-- Earlier QA runs may have deleted the creator account before cleanup; remove only their exact synthetic templates.
delete from public.contract_templates t
where t.body like 'QA MODELO %'
   or t.body like 'QA MODELO DE TESTE %'
   or t.body like 'QA SANDBOX %'
   or t.body like 'CONTRATO DE COMPRA A PRAZO%';
delete from public.notification_jobs where store_id in (select id from qa_stores);
delete from public.store_payouts where store_id in (select id from qa_stores);
update public.installments set agreement_id = null where store_id in (select id from qa_stores);
delete from public.agreement_installments where store_id in (select id from qa_stores);
delete from public.agreement_items where agreement_id in (select id from public.agreements where store_id in (select id from qa_stores));
delete from public.agreements where store_id in (select id from qa_stores);
delete from public.store_payouts where store_id in (select id from qa_stores);
delete from public.store_payout_batches where store_id in (select id from qa_stores);
delete from public.user_notifications where store_id in (select id from qa_stores) or user_id in (select id from qa_users);
delete from public.operator_whatsapp_alerts where store_id in (select id from qa_stores);
delete from public.installments where store_id in (select id from qa_stores);
delete from public.stock_movements where store_id in (select id from qa_stores);
delete from public.sales where store_id in (select id from qa_stores);
delete from public.application_decisions where store_id in (select id from qa_stores);
delete from public.application_documents where store_id in (select id from qa_stores);
delete from public.audit_events where store_id in (select id from qa_stores) or actor_id in (select id from qa_users);
delete from public.applications where store_id in (select id from qa_stores);
delete from public.product_variants where store_id in (select id from qa_stores);
delete from public.store_products where store_id in (select id from qa_stores);
-- Customer app sessions and login codes of QA customers (fresh CPFs; kept when a real store has the same CPF).
create temp table qa_cpfs as select cpf from public.customers where store_id in (select id from qa_stores)
  except select cpf from public.customers where store_id not in (select id from qa_stores);
delete from public.customer_sessions where cpf in (select cpf from qa_cpfs);
delete from public.customer_login_codes where cpf in (select cpf from qa_cpfs);
delete from public.customers where store_id in (select id from qa_stores);
delete from public.store_fees where store_id in (select id from qa_stores);
delete from public.store_branch_access where user_id in (select id from qa_users) or store_id in (select id from qa_stores);
delete from public.user_memberships where user_id in (select id from qa_users) or store_id in (select id from qa_stores);
delete from public.store_signup_requests where store_id in (select id from qa_stores) or data ->> 'name' like 'Loja Teste QA%';
delete from public.store_signup_invites where label like 'QA %' and id not in (select invite_id from public.store_signup_requests);
-- bank_charge_history is immutable by trigger; QA rows only, so skip triggers for this one statement.
set local session_replication_role = replica;
delete from public.bank_charge_history where store_id in (select id from qa_stores);
set local session_replication_role = origin;
-- Removing QA applications above can append audit rows after the first cleanup pass.
delete from public.audit_events where store_id in (select id from qa_stores) or actor_id in (select id from qa_users);
delete from public.stores where id in (select id from qa_stores);
delete from auth.users where id in (select id from qa_users);
select (select count(*) from public.stores where slug like 'loja-teste-qa%' or slug like 'loja-sandbox-asaas-%') as lojas_qa, (select count(*) from auth.users where email like 'qa-%@example.com') as usuarios_qa;
do $$
begin
  if exists (select 1 from public.stores where slug like 'loja-teste-qa%' or slug like 'loja-sandbox-asaas-%') then
    raise exception 'QA cleanup incomplete: QA stores remain';
  end if;
  if exists (select 1 from public.contract_templates t where t.body like 'QA MODELO %' or t.body like 'QA MODELO DE TESTE %' or t.body like 'QA SANDBOX %' or t.body like 'CONTRATO DE COMPRA A PRAZO%') then
    raise exception 'QA cleanup incomplete: synthetic contract templates remain';
  end if;
end $$;
