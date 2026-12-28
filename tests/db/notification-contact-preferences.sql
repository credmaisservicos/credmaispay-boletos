-- requires: store-delivery-isolation.sql
-- An authenticated opt-out applies to both collection queues.
create or replace function private.automatic_collection_open(p_at timestamptz)
returns boolean language sql immutable strict set search_path='' as $$ select true $$;

do $$
declare
  v_sale uuid := current_setting('qa.delivery.sale_a')::uuid;
  v_store uuid := current_setting('qa.delivery.store_a')::uuid;
  v_customer uuid := current_setting('qa.delivery.customer_a')::uuid;
  v_operator uuid := gen_random_uuid();
  v_installment uuid := gen_random_uuid();
  v_cpf text;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_token text := repeat('T',43);
  v_jobs text[];
begin
  select cpf into v_cpf from public.customers where id = v_customer;
  insert into public.customer_sessions(cpf, token_hash)
    values(v_cpf, encode(extensions.digest(v_token,'sha256'),'hex'));
  insert into auth.users(id,email) values(v_operator,v_operator || '@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values(v_operator,'operator','finance');
  insert into public.installments(id,store_id,sale_id,installment_number,due_on,amount_cents,status,boleto_url)
    values(v_installment,v_store,v_sale,1,v_today-30,10000,'issued','https://boleto.example.invalid/prefs');
  insert into public.notification_jobs(store_id, installment_id, channel, scheduled_on, reminder_kind, reminder_stage)
    select v_store, v_installment, delivery.channel, v_today, 'overdue_3', 1
    from (values ('email'), ('whatsapp')) delivery(channel) on conflict do nothing;

  perform set_config('request.jwt.claims','{"role":"anon"}',true);
  set local role anon;
  if public.customer_set_contact_pref(v_token,'whatsapp',false) is distinct from 'ok' then
    raise exception 'signed-in contact preference could not be stored';
  end if;
  if public.customer_set_contact_pref(repeat('F',43),'email',false) is distinct from 'invalid_session' then
    raise exception 'unsigned contact preference was accepted';
  end if;
  reset role;

  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  select array_agg(j.channel order by j.channel) into v_jobs
  from public.claim_due_notification_jobs(array['whatsapp','email'],25,false) j
  where j.job_id in (select q.id from public.notification_jobs q where q.installment_id = v_installment);
  if v_jobs is distinct from array['email'] then
    raise exception 'automatic collection claimed an opted-out channel: %', v_jobs;
  end if;
  reset role;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',v_operator)::text,true);
  set local role authenticated;
  if public.claim_collection_send(v_sale,array['email','whatsapp']) is distinct from array['email'] then
    raise exception 'manual collection claimed an opted-out channel';
  end if;
  reset role;
end;
$$;
