-- These RPCs serve public pages or validate their own customer or link token.
-- Restrict both global and per-schema defaults, because schema defaults are additive.
alter default privileges revoke execute on functions from public,anon;
alter default privileges in schema public,private revoke execute on functions from public,anon;

do $$
declare
  v_public oid[]:=array[
    'public.case_followup_aftersales(text, integer, uuid, text, uuid)'::regprocedure,
    'public.case_followup_customer_decisions(text, integer)'::regprocedure,
    'public.case_followup_history(uuid, integer, text)'::regprocedure,
    'public.customer_activity_preferences(text)'::regprocedure,
    'public.customer_agreement_offers(text)'::regprocedure,
    'public.customer_agreement_pix_target(text, uuid, integer)'::regprocedure,
    'public.customer_agreement_proposals(text)'::regprocedure,
    'public.customer_announcements_list(text)'::regprocedure,
    'public.customer_answer_agreement_proposal(text, uuid, boolean)'::regprocedure,
    'public.customer_cancel_interest(text, uuid)'::regprocedure,
    'public.customer_contact_info(text)'::regprocedure,
    'public.customer_contact_prefs(text)'::regprocedure,
    'public.customer_contact_recovery_info(uuid, text)'::regprocedure,
    'public.customer_contract(text, uuid)'::regprocedure,
    'public.customer_create_request(text, text, uuid, text)'::regprocedure,
    'public.customer_installment_bundle(text, uuid, integer[])'::regprocedure,
    'public.customer_installment_pix_target(text, uuid, integer)'::regprocedure,
    'public.customer_interest_stores(text)'::regprocedure,
    'public.customer_interests_list(text)'::regprocedure,
    'public.customer_interests_page(text, integer, text, text, date, date)'::regprocedure,
    'public.customer_latest_request(text)'::regprocedure,
    'public.customer_lgpd_request(text, text, text)'::regprocedure,
    'public.customer_lgpd_requests(text)'::regprocedure,
    'public.customer_logout(text)'::regprocedure,
    'public.customer_logout_others(text)'::regprocedure,
    'public.customer_manage_activity(text, text, text, timestamp with time zone)'::regprocedure,
    'public.customer_manage_request(text, uuid, text, text)'::regprocedure,
    'public.customer_notices_list(text)'::regprocedure,
    'public.customer_overview(text)'::regprocedure,
    'public.customer_passkey_add(text, text, text, text, bigint, text[], text)'::regprocedure,
    'public.customer_passkey_begin(text, text)'::regprocedure,
    'public.customer_passkey_remove(text, uuid)'::regprocedure,
    'public.customer_passkeys_list(text)'::regprocedure,
    'public.customer_preapproval(text)'::regprocedure,
    'public.customer_purchase_extras(text, uuid)'::regprocedure,
    'public.customer_push_prefs(text)'::regprocedure,
    'public.customer_push_subscribe(text, text, text, text)'::regprocedure,
    'public.customer_push_unsubscribe(text, text)'::regprocedure,
    'public.customer_rate_purchase(text, uuid, integer, integer, text)'::regprocedure,
    'public.customer_referrals(text)'::regprocedure,
    'public.customer_renegotiation(text, uuid, bigint, integer, bigint, boolean, bigint)'::regprocedure,
    'public.customer_request_agreement_offer(text, uuid, integer)'::regprocedure,
    'public.customer_request_details(text)'::regprocedure,
    'public.customer_request_feedback(text, uuid, integer, boolean, text)'::regprocedure,
    'public.customer_sale_payoff(text, uuid)'::regprocedure,
    'public.customer_save_interest(text, uuid, uuid, text, bigint, bigint, integer, text, text, text, boolean)'::regprocedure,
    'public.customer_self_export(text)'::regprocedure,
    'public.customer_session_revoke(text, uuid)'::regprocedure,
    'public.customer_sessions_list(text)'::regprocedure,
    'public.customer_set_contact_pref(text, text, boolean)'::regprocedure,
    'public.customer_set_push_pref(text, integer)'::regprocedure,
    'public.customer_timeline_inbox(text, integer, text, boolean)'::regprocedure,
    'public.customer_timeline_page(text, integer, text)'::regprocedure,
    'public.customer_timeline_read(text, text, timestamp with time zone, boolean)'::regprocedure,
    'public.pay_link_agreement_pix_target(text, integer)'::regprocedure,
    'public.pay_link_bundle(text, integer[])'::regprocedure,
    'public.pay_link_installment_pix_target(text, integer)'::regprocedure,
    'public.pay_link_view(text)'::regprocedure,
    'public.portal_agreement_pix_target(text, integer)'::regprocedure,
    'public.portal_contract(text)'::regprocedure,
    'public.portal_installment_pix_target(text, integer)'::regprocedure,
    'public.portal_view(text)'::regprocedure,
    'public.public_legal_info()'::regprocedure,
    'public.public_partner_stores()'::regprocedure,
    'public.public_referral_name(text)'::regprocedure,
    'public.public_referral_program()'::regprocedure,
    'public.public_simulation_rates()'::regprocedure,
    'public.public_store_page(text)'::regprocedure,
    'public.public_store_products(text)'::regprocedure,
    'public.public_store_visit(text, text)'::regprocedure,
    'public.public_support_info()'::regprocedure,
    'public.reserve_customer_payment_proof(text, uuid)'::regprocedure,
    'public.store_signup_invite_status(text)'::regprocedure,
    'public.store_signup_public_status(text)'::regprocedure,
    'public.submit_store_signup(text, jsonb)'::regprocedure,
    'public.upload_session_info(text)'::regprocedure
  ];
  v_function record;
begin
  for v_function in
    select format('%I.%I(%s)',n.nspname,p.proname,oidvectortypes(p.proargtypes)) as signature,
      has_function_privilege('authenticated',p.oid,'EXECUTE') as auth_execute,
      has_function_privilege('service_role',p.oid,'EXECUTE') as service_execute
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('public','private') and p.prokind='f'
      and not p.oid=any(v_public) and has_function_privilege('anon',p.oid,'EXECUTE')
      and not exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e')
  loop
    execute format('revoke execute on function %s from public,anon',v_function.signature);
    if v_function.auth_execute then
      execute format('grant execute on function %s to authenticated',v_function.signature);
    end if;
    if v_function.service_execute then
      execute format('grant execute on function %s to service_role',v_function.signature);
    end if;
  end loop;
end;
$$;
