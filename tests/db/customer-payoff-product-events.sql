-- requires: payment-method-exclusivity.sql
create function pg_temp.change_payoff_session_during_attach() returns trigger language plpgsql as $$
begin
  case current_setting('qa.payoff.metric_case', true)
    when 'revoked_after_attach' then
      update public.customer_sessions set revoked_at=clock_timestamp()
      where token_hash=encode(extensions.digest(current_setting('qa.payments.session'),'sha256'),'hex');
    when 'expired_after_attach' then
      update public.customer_sessions set expires_at=clock_timestamp()
      where token_hash=encode(extensions.digest(current_setting('qa.payments.session'),'sha256'),'hex');
    when 'operational_attach_canceled' then raise query_canceled using message='synthetic cancellation in payment attachment';
    else null;
  end case;
  return new;
end;
$$;
create trigger qa_payoff_change_session after insert on public.sale_payoffs
  for each row execute function pg_temp.change_payoff_session_during_attach();

create function pg_temp.cancel_payoff_metric_write() returns trigger language plpgsql as $$
declare v_case text:=current_setting('qa.payoff.metric_case', true);
begin
  if (v_case='generation_canceled' and new.event='customer.pix_generated')
    or (v_case='paid_canceled' and new.event='customer.pix_paid') then
    raise query_canceled using message='synthetic cancellation limited to the metric write';
  end if;
  return new;
end;
$$;
create trigger qa_payoff_cancel_metric before insert on private.product_events
  for each row execute function pg_temp.cancel_payoff_metric_write();

do $$
declare
  v_fixture_store uuid := current_setting('qa.payments.store')::uuid;
  v_other_store uuid := gen_random_uuid();
  v_fixture_customer uuid := current_setting('qa.payments.customer')::uuid;
  v_other_store_customer uuid := gen_random_uuid();
  v_owner uuid := current_setting('qa.payments.owner')::uuid;
  v_hash text := encode(extensions.digest(current_setting('qa.payments.session'),'sha256'),'hex');
  v_other_hash text := repeat('a',64);
  v_case text;
  v_store uuid;
  v_customer uuid;
  v_app uuid;
  v_sale uuid;
  v_charge text;
  v_remote text;
  v_claim uuid;
  v_amount bigint;
  v_generated integer := 0;
  v_paid integer := 0;
begin
  insert into public.stores(id,name,slug) values (v_other_store,'Other payment unit',v_other_store::text);
  insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by)
  select v_other_store_customer,v_other_store,'Customer fixture',c.cpf,'','',v_owner
  from public.customers c where c.id=v_fixture_customer;
  insert into public.customer_sessions(cpf,token_hash,expires_at)
  values ('19100000147',v_other_hash,now()+interval '1 day');
  insert into public.feature_flag_stores(flag_key,store_id) values ('metricas_de_uso',v_fixture_store);
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);

  foreach v_case in array array['eligible','disabled_at_payment','disabled','outside_pilot','wrong_customer',
    'foreign_charge','old_path','analytics_failed','revoked_after_attach','expired_after_attach',
    'operational_attach_canceled','generation_canceled','paid_canceled','paid_metric_failed'] loop
    perform set_config('qa.payoff.metric_case',v_case,true);
    update public.customer_sessions set revoked_at=null,expires_at=now()+interval '1 day' where token_hash=v_hash;
    update public.feature_flags set state=case when v_case='disabled' then 'off' else 'pilot' end where key='metricas_de_uso';
    v_store:=case when v_case='outside_pilot' then v_other_store else v_fixture_store end;
    v_customer:=case when v_case='outside_pilot' then v_other_store_customer else v_fixture_customer end;
    v_remote:='pay_metrics_'||replace(v_case,'_','');
    v_charge:='asaas:sandbox:'||v_remote;
    insert into public.applications(request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_installment_count,
      proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
    values (gen_random_uuid(),v_store,v_customer,10000,2,5000,current_date,v_owner,now()) returning id into v_app;
    insert into public.sales(store_id,application_id,sale_amount_cents,entry_cents,installment_count,installment_cents,total_installments_cents,created_by)
    values (v_store,v_app,10000,0,2,5000,10000,v_owner) returning id into v_sale;
    insert into public.installments(store_id,sale_id,installment_number,due_on,amount_cents)
    values (v_store,v_sale,1,current_date,5000),(v_store,v_sale,2,current_date+30,5000);
    insert into public.sale_contracts(store_id,sale_id,template_version,body,body_sha256)
    values (v_store,v_sale,1,'QA contract',encode(extensions.digest('QA contract','sha256'),'hex'))
    on conflict(sale_id) do nothing;
    update public.sale_contracts set status='accepted',accepted_at=now(),accepted_name='QA Customer',accepted_sha256=body_sha256,
      accepted_pdf_sha256=repeat('a',64),accepted_pdf_path=v_sale::text||'/'||gen_random_uuid()::text||'.pdf',accepted_channel='customer_session'
    where sale_id=v_sale;
    select sum(pay_cents) into v_amount from private.sale_payoff_items(v_sale,(now() at time zone 'America/Sao_Paulo')::date);
    insert into public.asaas_operations(store_id,environment,kind,operation_key,target_reference,request_hash,
      amount_cents,billing_type,external_reference,customer_id,remote_id,state)
    values (case when v_case='foreign_charge' then v_other_store else v_store end,'sandbox','charge','metrics-'||v_case,'payoff:'||v_sale,
      repeat('b',64),v_amount,'PIX','cmp-metrics-'||v_case,'cus_metrics_fixture',v_remote,'created');
    if v_case='analytics_failed' then
      execute format('alter table private.product_customer_app_pix_payoffs add check (sale_id <> %L::uuid) not valid',v_sale);
    end if;

    set local role service_role;
    v_claim:=(public.reserve_sale_payoff(v_sale,v_amount)->>'reservation_id')::uuid;
    if v_claim is null then raise exception 'fixture did not reserve a payoff for %',v_case; end if;
    if v_case='old_path' then
      perform public.attach_reserved_sale_payoff_charge(v_sale,v_claim,v_charge,'pix',now()+interval '1 day',v_amount);
    else
      if v_case='operational_attach_canceled' then
        begin
          perform public.attach_customer_app_sale_payoff_charge(v_hash,v_sale,v_claim,v_charge,'pix',now()+interval '1 day',v_amount);
          raise exception 'a cancellation of the original attachment was swallowed';
        exception when query_canceled then null;
        end;
        if exists(select 1 from public.sale_payoffs p where p.sale_id=v_sale) then
          raise exception 'a canceled original attachment was persisted';
        end if;
        perform set_config('qa.payoff.metric_case','',true);
      end if;
      perform public.attach_customer_app_sale_payoff_charge(
        case when v_case='wrong_customer' then v_other_hash else v_hash end,v_sale,v_claim,v_charge,'pix',now()+interval '1 day',v_amount);
    end if;
    if public.reserve_sale_payoff(v_sale,v_amount)->>'copyPaste' is distinct from 'pix' then
      raise exception 'a fresh payment attachment could not be reused for %',v_case;
    end if;
    reset role;
    if v_case in ('eligible','disabled_at_payment','operational_attach_canceled','paid_canceled','paid_metric_failed') then
      v_generated:=v_generated+1;
      if not exists (select 1 from private.product_customer_app_pix_payoffs m
        join public.sale_payoffs p on p.id=m.payoff_id
        where m.sale_id=v_sale and m.charge_id=v_charge and p.store_id=v_store) then
        raise exception 'verified app issuance has no immutable correlation for %',v_case;
      end if;
    elsif exists(select 1 from private.product_customer_app_pix_payoffs where sale_id=v_sale) then
      raise exception 'an issuance without provenance was attributed for %',v_case;
    end if;
    if v_case='disabled_at_payment' then
      update public.feature_flags set state='off' where key='metricas_de_uso';
    elsif v_case='paid_metric_failed' then
      -- Existing historical paid events persist while new metric insertion fails.
      alter table private.product_events add check (event<>'customer.pix_paid') not valid;
    end if;

    set local role service_role;
    if public.record_provider_payment('asaas','metrics-event-'||v_case,v_charge,v_amount,now()) is distinct from 'payoff_paid'
      or public.record_provider_payment('asaas','metrics-duplicate-'||v_case,v_charge,v_amount,now()) is distinct from 'duplicate' then
      raise exception 'telemetry or replay interfered with provider settlement for %',v_case;
    end if;
    reset role;
    if v_case in ('eligible','operational_attach_canceled') then v_paid:=v_paid+1; end if;
    if (select count(*) from private.product_events where event='customer.pix_generated')<>v_generated
      or (select count(*) from private.product_events where event='customer.pix_paid')<>v_paid
      or exists(select 1 from private.product_events where event in ('customer.pix_generated','customer.pix_paid')
        and (store_id<>v_fixture_store or panel<>'cliente' or properties<>'{}'::jsonb
          or actor_role is distinct from case event when 'customer.pix_generated' then 'customer' else 'system' end)) then
      raise exception 'incorrect, duplicated or leaky metrics for %',v_case;
    end if;
  end loop;

  if has_function_privilege('anon','public.attach_customer_app_sale_payoff_charge(text,uuid,uuid,text,text,timestamptz,bigint)','execute')
    or has_function_privilege('authenticated','public.attach_customer_app_sale_payoff_charge(text,uuid,uuid,text,text,timestamptz,bigint)','execute')
    or has_table_privilege('service_role','private.product_customer_app_pix_payoffs','insert') then
    raise exception 'an untrusted caller can attest issuance origin';
  end if;
end;
$$;
