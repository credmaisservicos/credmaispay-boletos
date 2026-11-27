-- Only run inside the loopback, disposable cluster created by run-load-benchmark-local.mjs.
create temp table load_size as select
  3000 / current_setting('qa.load.divisor')::int as stores,
  300000 / current_setting('qa.load.divisor')::int as customers,
  100000 / current_setting('qa.load.divisor')::int as sales,
  24000 / current_setting('qa.load.divisor')::int as queued,
  20000 / current_setting('qa.load.divisor')::int as events;

create function pg_temp.load_id(kind text, n bigint) returns uuid
language sql immutable strict as $$
  select ('f9010000-0000-4000-' || kind || '-' || lpad(n::text, 12, '0'))::uuid
$$;

create function pg_temp.load_batch(row_limit int) returns setof int
language sql stable as $$
  select generate_series(current_setting('qa.load.first')::int,least(row_limit,current_setting('qa.load.last')::int))
$$;

insert into auth.users(id,email) values ('f9010000-0000-4000-8000-000000000001','operador-carga@example.invalid');
insert into public.user_memberships(user_id,role,operator_role) values ('f9010000-0000-4000-8000-000000000001','operator','admin');

insert into public.stores(id,name,slug,city,state)
  select pg_temp.load_id('8001',n), 'Loja Carga '||lpad(n::text,4,'0'), 'carga-qa-'||n, 'São Paulo','SP'
  from load_size cross join lateral generate_series(1,stores) g(n);

-- carga: clientes
-- The deliberately wrong first check digit keeps the fixture outside the set of valid CPFs.
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by)
  select pg_temp.load_id('8002',n),pg_temp.load_id('8001',1+(n-1)%stores),
    'Cliente Carga '||lpad(n::text,6,'0'),b.body||((d.first_digit+1)%10)::text||'0','','contato-carga@example.invalid',
    'f9010000-0000-4000-8000-000000000001'
  from load_size cross join lateral pg_temp.load_batch(customers) g(n)
  cross join lateral (select lpad(n::text,9,'0') as body) b
  cross join lateral (
    select (sum(substring(b.body,p,1)::int*(11-p))*10)%11%10 as first_digit from generate_series(1,9) x(p)
  ) d;

-- carga: solicitacoes
insert into public.applications(id,request_key,protocol,store_id,customer_id,status,proposed_sale_amount_cents,
  proposed_installment_count,proposed_installment_cents,proposed_first_due_on,created_by,consent_at,submitted_at,created_at,customer_waiting)
  select pg_temp.load_id('8003',n),pg_temp.load_id('8008',n),'QA-CARGA-'||n,
    pg_temp.load_id('8001',1+(n-1)%stores),pg_temp.load_id('8002',n),
    case when n<=sales then 'sale_completed' when n%4<2 then 'submitted'
      when n%4=2 then 'in_review' else 'needs_information' end,
    100000,10,10000,current_date+(n%241)-120,'f9010000-0000-4000-8000-000000000001',
    now()-n*interval '1 second',now()-n*interval '1 second',now()-n*interval '1 second',n%7=0
  from load_size cross join lateral pg_temp.load_batch(sales+queued) g(n);

-- carga: vendas
insert into public.sales(id,store_id,application_id,sale_amount_cents,entry_cents,entry_status,installment_count,
  installment_cents,total_installments_cents,created_by,created_at)
  select pg_temp.load_id('8004',n),pg_temp.load_id('8001',1+(n-1)%stores),pg_temp.load_id('8003',n),
    100000,0,'not_required',10,10000,100000,'f9010000-0000-4000-8000-000000000001',now()-n*interval '1 second'
  from load_size cross join lateral pg_temp.load_batch(sales) g(n);

-- Populate the synthetic acceptance before the sale's deferred contract-generation trigger at commit.
insert into public.sale_contracts(store_id,sale_id,template_version,body,body_sha256,status,
  accepted_at,accepted_name,accepted_sha256,accepted_pdf_sha256,accepted_pdf_path,accepted_channel)
  select s.store_id,s.id,1,'Contrato fictício de carga',repeat('b',64),'accepted',
    s.created_at,'Aceite fictício',repeat('b',64),repeat('c',64),s.id||'/'||s.id||'.pdf','customer_session'
  from load_size cross join lateral pg_temp.load_batch(sales) g(n)
  join public.sales s on s.id=pg_temp.load_id('8004',n);

-- carga: parcelas
insert into public.installments(id,store_id,sale_id,installment_number,due_on,amount_cents,status,paid_at,created_at)
  select pg_temp.load_id('8005',(n-1)*10+i),pg_temp.load_id('8001',1+(n-1)%stores),pg_temp.load_id('8004',n),
    i,current_date+(n%241)-120+(i-1)*30,10000,
    case when (n+i)%7=0 then 'paid' else 'scheduled' end,
    case when (n+i)%7=0 then now()-interval '1 day' end,now()-n*interval '1 second'
  from load_size cross join lateral pg_temp.load_batch(sales) g(n) cross join generate_series(1,10) p(i);

-- carga: eventos
insert into public.asaas_operations(store_id,environment,kind,operation_key,target_reference,request_hash,
  amount_cents,billing_type,external_reference,state,created_at,updated_at)
  select pg_temp.load_id('8001',1+(n-1)%stores),'sandbox','charge','carga-op-'||n,
    'installment:'||pg_temp.load_id('8005',n),repeat('a',64),10000,'BOLETO','carga-op-'||n,
    case when n%4=0 then 'uncertain' else 'closed' end,now()-interval '3 hours',now()-interval '3 hours'
  from load_size cross join lateral generate_series(1,events) g(n);

insert into public.provider_webhook_events(provider,event_id,charge_id,amount_cents,received_at,processed_at,outcome)
  select 'asaas','carga-pagamento-'||n,'asaas:sandbox:carga_'||n,10000,
    now()-n*interval '1 minute',now()-n*interval '1 minute',case when n%10=0 then 'unknown_charge' else 'ok' end
  from load_size cross join lateral generate_series(1,events) g(n);

insert into public.asaas_webhook_log(event_id,event_type,remote_id,received_at,queued_at)
  select 'sandbox:carga-evento-'||n,'PAYMENT_RECEIVED','carga_'||((n-1)%greatest(10,events/5)),
    now()-interval '1 hour',now()-interval '1 hour'
  from load_size cross join lateral generate_series(1,events) g(n);

insert into private.asaas_webhook_queue(event_id,environment,family,remote_id,next_attempt_at)
  select event_id,'sandbox','payment',remote_id,now()-interval '1 minute'
  from public.asaas_webhook_log order by event_id;

analyze;
