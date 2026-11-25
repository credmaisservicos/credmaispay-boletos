-- Direct, already-paid retail sales are separate from credit sales and Asaas.
create table public.store_retail_sales (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  request_key uuid not null,
  request_fingerprint text not null check (request_fingerprint ~ '^[0-9a-f]{64}$'),
  payment_method text not null check (payment_method in ('cash','pix','debit_card','credit_card')),
  customer_name text check (customer_name is null or length(trim(customer_name)) between 2 and 120),
  customer_phone text check (customer_phone is null or customer_phone ~ '^[0-9]{8,20}$'),
  total_cents bigint not null default 0 check (total_cents >= 0),
  sold_by uuid not null references auth.users(id),
  paid_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint store_retail_sales_id_store_key unique (id,store_id),
  constraint store_retail_sales_request_key unique (store_id,request_key)
);
create index store_retail_sales_day_idx on public.store_retail_sales(store_id,paid_at desc);
create index store_retail_sales_sold_by_idx on public.store_retail_sales(sold_by);
alter table public.store_retail_sales enable row level security;
revoke all on public.store_retail_sales from public,anon,authenticated;
grant select on public.store_retail_sales to authenticated;
create policy store_retail_sales_read on public.store_retail_sales for select to authenticated
  using (store_id=(select private.current_store_id()) and (select private.store_can('vender')));

create table public.store_retail_sale_items (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  sale_id uuid not null,
  product_id uuid not null,
  variant_id uuid,
  product_name text not null check (length(trim(product_name)) between 2 and 120),
  variant_attributes jsonb not null default '{}'::jsonb check (jsonb_typeof(variant_attributes)='object' and pg_column_size(variant_attributes)<=2048),
  quantity integer not null check (quantity between 1 and 100000),
  unit_price_cents bigint not null check (unit_price_cents between 1 and 99999999999),
  total_cents bigint not null check (total_cents=quantity::bigint*unit_price_cents),
  created_at timestamptz not null default now(),
  constraint store_retail_sale_items_sale_fk foreign key (sale_id,store_id) references public.store_retail_sales(id,store_id),
  constraint store_retail_sale_items_product_fk foreign key (product_id,store_id) references public.store_products(id,store_id),
  constraint store_retail_sale_items_variant_fk foreign key (variant_id,product_id) references public.product_variants(id,product_id),
  constraint store_retail_sale_items_id_sale_store_key unique (id,sale_id,store_id),
  constraint store_retail_sale_items_unique_item unique (sale_id,product_id,variant_id)
);
create index store_retail_sale_items_sale_idx on public.store_retail_sale_items(store_id,sale_id);
create index store_retail_sale_items_product_idx on public.store_retail_sale_items(product_id,store_id);
create index store_retail_sale_items_variant_idx on public.store_retail_sale_items(variant_id,product_id) where variant_id is not null;
alter table public.store_retail_sale_items enable row level security;
revoke all on public.store_retail_sale_items from public,anon,authenticated;
grant select on public.store_retail_sale_items to authenticated;
create policy store_retail_sale_items_read on public.store_retail_sale_items for select to authenticated
  using (store_id=(select private.current_store_id()) and (select private.store_can('vender'))
    and exists(select 1 from public.store_retail_sales s where s.id=store_retail_sale_items.sale_id and s.store_id=store_retail_sale_items.store_id));

alter table public.stock_movements add column retail_sale_id uuid;
alter table public.stock_movements add constraint stock_movements_retail_sale_fk
  foreign key (retail_sale_id,store_id) references public.store_retail_sales(id,store_id);
alter table public.stock_movements drop constraint stock_movements_reason_check;
alter table public.stock_movements add constraint stock_movements_reason_check
  check (reason in ('entrada','venda','cancelamento','ajuste','perda','devolucao','venda_direta'));
alter table public.stock_movements drop constraint stock_movements_sale_reason;
alter table public.stock_movements add constraint stock_movements_sale_refs check (
  (reason in ('venda','cancelamento') and sale_id is not null and retail_sale_id is null)
  or (reason='venda_direta' and sale_id is null and retail_sale_id is not null)
  or (reason not in ('venda','cancelamento','venda_direta') and sale_id is null and retail_sale_id is null)
);
create index stock_movements_retail_sale_idx on public.stock_movements(retail_sale_id) where retail_sale_id is not null;

create function public.store_create_retail_sale(p_request_key uuid,p_payment_method text,p_customer_name text,p_customer_phone text,p_items jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  v_store uuid:=private.store_modules_access();
  v_sale_id uuid;
  v_item jsonb;
  v_product public.store_products%rowtype;
  v_variant public.product_variants%rowtype;
  v_product_id uuid;
  v_variant_id uuid;
  v_quantity integer;
  v_price bigint;
  v_total bigint:=0;
  v_name text:=nullif(trim(coalesce(p_customer_name,'')),'');
  v_phone text:=nullif(regexp_replace(coalesce(p_customer_phone,''),'[^0-9]','','g'),'');
  v_fingerprint text;
  v_existing_fingerprint text;
  v_stock integer;
begin
  if coalesce(public.store_billing_block(v_store),true) then
    raise exception 'store selling access required' using errcode='42501';
  end if;
  if p_request_key is null or p_payment_method is null or p_payment_method not in ('cash','pix','debit_card','credit_card') then
    raise exception 'invalid retail sale' using errcode='22023';
  end if;
  if v_name is not null and length(v_name) not between 2 and 120 then raise exception 'invalid customer name' using errcode='22023'; end if;
  if v_phone is not null and v_phone !~ '^[0-9]{8,20}$' then raise exception 'invalid customer phone' using errcode='22023'; end if;
  if p_items is null or jsonb_typeof(p_items)<>'array' then
    raise exception 'invalid retail sale items' using errcode='22023';
  end if;
  if jsonb_array_length(p_items) not between 1 and 30 then
    raise exception 'invalid retail sale items' using errcode='22023';
  end if;
  if exists(
    select 1 from jsonb_array_elements(p_items) as item(value)
    where jsonb_typeof(item.value)<>'object'
      or coalesce(item.value->>'product_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
      or (item.value->>'variant_id' is not null and item.value->>'variant_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')
      or coalesce(item.value->>'quantity','') !~ '^[1-9][0-9]{0,5}$'
      or case when coalesce(item.value->>'quantity','') ~ '^[1-9][0-9]{0,5}$' then (item.value->>'quantity')::integer>100000 else false end
  ) then raise exception 'invalid retail sale items' using errcode='22023'; end if;
  if exists(
    select 1 from (
      select (item.value->>'product_id')::uuid product_id,nullif(item.value->>'variant_id','')::uuid variant_id
      from jsonb_array_elements(p_items) as item(value) group by 1,2 having count(*)>1
    ) duplicate_items
  ) then raise exception 'duplicate retail sale item' using errcode='22023'; end if;

  select encode(extensions.digest(convert_to(jsonb_build_object(
    'payment_method',p_payment_method,'customer_name',v_name,'customer_phone',v_phone,
    'items',(select jsonb_agg(jsonb_build_object('product_id',(item.value->>'product_id')::uuid,
      'variant_id',nullif(item.value->>'variant_id','')::uuid,'quantity',(item.value->>'quantity')::integer)
      order by (item.value->>'product_id')::uuid,nullif(item.value->>'variant_id','')::uuid nulls first)
      from jsonb_array_elements(p_items) as item(value))
  )::text,'UTF8'),'sha256'),'hex') into v_fingerprint;

  -- The unique request key is claimed before touching inventory; retries return without a second decrement.
  insert into public.store_retail_sales(store_id,request_key,request_fingerprint,payment_method,customer_name,customer_phone,total_cents,sold_by)
    values(v_store,p_request_key,v_fingerprint,p_payment_method,v_name,v_phone,0,(select auth.uid()))
    on conflict(store_id,request_key) do nothing returning id into v_sale_id;
  if v_sale_id is null then
    select id,request_fingerprint into v_sale_id,v_existing_fingerprint from public.store_retail_sales where store_id=v_store and request_key=p_request_key;
    if not found then raise exception 'retail sale retry could not be reconciled' using errcode='40001'; end if;
    if v_existing_fingerprint is distinct from v_fingerprint then raise exception 'retail sale request payload changed' using errcode='P2001'; end if;
    return v_sale_id;
  end if;

  for v_item in select item.value from jsonb_array_elements(p_items) as item(value)
    order by (item.value->>'product_id')::uuid,(item.value->>'variant_id')::uuid nulls first loop
    v_variant:=null;
    v_product_id:=(v_item->>'product_id')::uuid;
    v_variant_id:=nullif(v_item->>'variant_id','')::uuid;
    v_quantity:=(v_item->>'quantity')::integer;
    select * into v_product from public.store_products p
      where p.id=v_product_id and p.store_id=v_store and p.active for update;
    if not found then raise exception 'product unavailable' using errcode='P0002'; end if;
    if v_variant_id is null then
      if exists(select 1 from public.product_variants pv where pv.product_id=v_product_id and pv.store_id=v_store and pv.active) then
        raise exception 'select an active product variant' using errcode='22023';
      end if;
      v_price:=v_product.price_cents;
    else
      select * into v_variant from public.product_variants pv
        where pv.id=v_variant_id and pv.product_id=v_product_id and pv.store_id=v_store and pv.active for update;
      if not found then raise exception 'variant unavailable' using errcode='P0002'; end if;
      v_price:=coalesce(v_variant.price_cents,v_product.price_cents);
    end if;
    if v_product.track_stock then
      if v_variant_id is null then
        update public.store_products set stock_qty=stock_qty-v_quantity,updated_at=now()
          where id=v_product_id and store_id=v_store and stock_qty>=v_quantity returning stock_qty into v_stock;
      else
        update public.product_variants set stock_qty=stock_qty-v_quantity
          where id=v_variant_id and product_id=v_product_id and store_id=v_store and active and stock_qty>=v_quantity returning stock_qty into v_stock;
      end if;
      if not found then raise exception 'insufficient stock' using errcode='23514'; end if;
      insert into public.stock_movements(store_id,product_id,variant_id,delta,reason,note,retail_sale_id,created_by)
        values(v_store,v_product_id,v_variant_id,-v_quantity,'venda_direta','Venda paga pela loja',v_sale_id,(select auth.uid()));
    end if;
    insert into public.store_retail_sale_items(store_id,sale_id,product_id,variant_id,product_name,variant_attributes,quantity,unit_price_cents,total_cents)
      values(v_store,v_sale_id,v_product_id,v_variant_id,v_product.name,coalesce(v_variant.attributes,'{}'::jsonb),v_quantity,v_price,v_price*v_quantity);
    v_total:=v_total+v_price*v_quantity;
  end loop;
  update public.store_retail_sales set total_cents=v_total where id=v_sale_id and store_id=v_store;
  insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v_store,(select auth.uid()),'retail_sale.created',jsonb_build_object('sale_id',v_sale_id,'total_cents',v_total,'payment_method',p_payment_method));
  return v_sale_id;
end; $$;
revoke all on function public.store_create_retail_sale(uuid,text,text,text,jsonb) from public,anon;
grant execute on function public.store_create_retail_sale(uuid,text,text,text,jsonb) to authenticated;

create table public.store_retail_aftersale_cases (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  sale_id uuid not null,
  sale_item_id uuid not null,
  request_key uuid not null,
  kind text not null check (kind in ('warranty','exchange','return','repair')),
  status text not null default 'open' check (status in ('open','reviewing','awaiting_customer','in_progress','resolved','rejected','cancelled')),
  summary text not null check (length(trim(summary)) between 3 and 1000),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  request_fingerprint text not null check (request_fingerprint ~ '^[0-9a-f]{64}$'),
  constraint store_retail_aftersale_sale_fk foreign key(sale_id,store_id) references public.store_retail_sales(id,store_id),
  constraint store_retail_aftersale_item_fk foreign key(sale_item_id,sale_id,store_id) references public.store_retail_sale_items(id,sale_id,store_id),
  constraint store_retail_aftersale_id_store_key unique(id,store_id),
  constraint store_retail_aftersale_request_key unique(store_id,request_key)
);
create index store_retail_aftersale_sale_idx on public.store_retail_aftersale_cases(store_id,sale_id,created_at desc);
create index store_retail_aftersale_item_idx on public.store_retail_aftersale_cases(sale_item_id,sale_id,store_id);
create index store_retail_aftersale_creator_idx on public.store_retail_aftersale_cases(created_by);
alter table public.store_retail_aftersale_cases enable row level security;
revoke all on public.store_retail_aftersale_cases from public,anon,authenticated;
grant select on public.store_retail_aftersale_cases to authenticated;
create policy store_retail_aftersale_cases_read on public.store_retail_aftersale_cases for select to authenticated
  using (store_id=(select private.current_store_id()) and (select private.store_can('vender')));

create table public.store_retail_aftersale_events (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  case_id uuid not null,
  request_key uuid not null,
  request_fingerprint text not null check (request_fingerprint ~ '^[0-9a-f]{64}$'),
  event_type text not null check (event_type in ('opened','status_changed')),
  status text not null check (status in ('open','reviewing','awaiting_customer','in_progress','resolved','rejected','cancelled')),
  notes text not null check (length(trim(notes)) between 3 and 1000),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  constraint store_retail_aftersale_events_case_fk foreign key(case_id,store_id) references public.store_retail_aftersale_cases(id,store_id),
  constraint store_retail_aftersale_events_request_key unique(store_id,request_key)
);
create index store_retail_aftersale_events_case_idx on public.store_retail_aftersale_events(store_id,case_id,created_at,id);
create index store_retail_aftersale_events_creator_idx on public.store_retail_aftersale_events(created_by);
alter table public.store_retail_aftersale_events enable row level security;
revoke all on public.store_retail_aftersale_events from public,anon,authenticated;
grant select on public.store_retail_aftersale_events to authenticated;
create policy store_retail_aftersale_events_read on public.store_retail_aftersale_events for select to authenticated
  using (store_id=(select private.current_store_id()) and (select private.store_can('vender'))
    and exists(select 1 from public.store_retail_aftersale_cases c where c.id=store_retail_aftersale_events.case_id and c.store_id=store_retail_aftersale_events.store_id));

create function public.store_create_retail_aftersale_case(p_sale_id uuid,p_sale_item_id uuid,p_request_key uuid,p_kind text,p_summary text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_store uuid:=private.store_modules_access(); v_case_id uuid; v_summary text:=trim(coalesce(p_summary,''));
  v_fingerprint text; v_existing_fingerprint text;
begin
  if p_request_key is null or p_kind is null or p_kind not in ('warranty','exchange','return','repair') or length(v_summary) not between 3 and 1000 then
    raise exception 'invalid aftersale case' using errcode='22023';
  end if;
  v_fingerprint:=encode(extensions.digest(convert_to(jsonb_build_object('sale_id',p_sale_id,'sale_item_id',p_sale_item_id,
    'kind',p_kind,'summary',v_summary)::text,'UTF8'),'sha256'),'hex');
  select id,request_fingerprint into v_case_id,v_existing_fingerprint from public.store_retail_aftersale_cases where store_id=v_store and request_key=p_request_key;
  if v_case_id is not null then
    if v_existing_fingerprint is distinct from v_fingerprint then raise exception 'aftersale request payload changed' using errcode='P2001'; end if;
    return v_case_id;
  end if;
  if not exists(select 1 from public.store_retail_sales where id=p_sale_id and store_id=v_store)
    or not exists(select 1 from public.store_retail_sale_items where id=p_sale_item_id and sale_id=p_sale_id and store_id=v_store) then
    raise exception 'sale item unavailable' using errcode='42501';
  end if;
  insert into public.store_retail_aftersale_cases(store_id,sale_id,sale_item_id,request_key,request_fingerprint,kind,summary,created_by)
    values(v_store,p_sale_id,p_sale_item_id,p_request_key,v_fingerprint,p_kind,v_summary,(select auth.uid()))
    on conflict(store_id,request_key) do nothing returning id into v_case_id;
  if v_case_id is null then
    select id,request_fingerprint into v_case_id,v_existing_fingerprint from public.store_retail_aftersale_cases where store_id=v_store and request_key=p_request_key;
    if not found then raise exception 'aftersale retry could not be reconciled' using errcode='40001'; end if;
    if v_existing_fingerprint is distinct from v_fingerprint then raise exception 'aftersale request payload changed' using errcode='P2001'; end if;
    return v_case_id;
  end if;
  insert into public.store_retail_aftersale_events(store_id,case_id,request_key,request_fingerprint,event_type,status,notes,created_by)
    values(v_store,v_case_id,p_request_key,v_fingerprint,'opened','open',v_summary,(select auth.uid()));
  return v_case_id;
end; $$;
revoke all on function public.store_create_retail_aftersale_case(uuid,uuid,uuid,text,text) from public,anon;
grant execute on function public.store_create_retail_aftersale_case(uuid,uuid,uuid,text,text) to authenticated;

create function public.store_update_retail_aftersale_case(p_case_id uuid,p_request_key uuid,p_status text,p_notes text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_store uuid:=private.store_modules_access(); v_event_id uuid; v_current text; v_notes text:=trim(coalesce(p_notes,''));
  v_fingerprint text; v_existing_fingerprint text;
begin
  if p_request_key is null or p_status is null or p_status not in ('open','reviewing','awaiting_customer','in_progress','resolved','rejected','cancelled')
    or length(v_notes) not between 3 and 1000 then raise exception 'invalid aftersale update' using errcode='22023'; end if;
  v_fingerprint:=encode(extensions.digest(convert_to(jsonb_build_object('case_id',p_case_id,'status',p_status,'notes',v_notes)::text,'UTF8'),'sha256'),'hex');
  select id,request_fingerprint into v_event_id,v_existing_fingerprint from public.store_retail_aftersale_events where store_id=v_store and request_key=p_request_key;
  if v_event_id is not null then
    if v_existing_fingerprint is distinct from v_fingerprint then raise exception 'aftersale update payload changed' using errcode='P2001'; end if;
    return v_event_id;
  end if;
  select status into v_current from public.store_retail_aftersale_cases where id=p_case_id and store_id=v_store for update;
  if not found then raise exception 'aftersale case unavailable' using errcode='42501'; end if;
  select id,request_fingerprint into v_event_id,v_existing_fingerprint from public.store_retail_aftersale_events where store_id=v_store and request_key=p_request_key;
  if v_event_id is not null then
    if v_existing_fingerprint is distinct from v_fingerprint then raise exception 'aftersale update payload changed' using errcode='P2001'; end if;
    return v_event_id;
  end if;
  if not (
    (v_current='open' and p_status in ('reviewing','in_progress','cancelled'))
    or (v_current='reviewing' and p_status in ('awaiting_customer','in_progress','resolved','rejected','cancelled'))
    or (v_current='awaiting_customer' and p_status in ('reviewing','in_progress','cancelled'))
    or (v_current='in_progress' and p_status in ('awaiting_customer','resolved','rejected'))
  ) then raise exception 'invalid aftersale transition' using errcode='22023'; end if;
  update public.store_retail_aftersale_cases set status=p_status,updated_at=now() where id=p_case_id and store_id=v_store;
  insert into public.store_retail_aftersale_events(store_id,case_id,request_key,request_fingerprint,event_type,status,notes,created_by)
    values(v_store,p_case_id,p_request_key,v_fingerprint,'status_changed',p_status,v_notes,(select auth.uid()))
    on conflict(store_id,request_key) do nothing returning id into v_event_id;
  if v_event_id is null then
    select id,request_fingerprint into v_event_id,v_existing_fingerprint from public.store_retail_aftersale_events where store_id=v_store and request_key=p_request_key;
    if not found then raise exception 'aftersale update retry could not be reconciled' using errcode='40001'; end if;
    if v_existing_fingerprint is distinct from v_fingerprint then raise exception 'aftersale update payload changed' using errcode='P2001'; end if;
  end if;
  return v_event_id;
end; $$;
revoke all on function public.store_update_retail_aftersale_case(uuid,uuid,text,text) from public,anon;
grant execute on function public.store_update_retail_aftersale_case(uuid,uuid,text,text) to authenticated;

create or replace function public.store_daily_cash(p_store_id uuid,p_day date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_scope uuid:=private.summary_store_scope(p_store_id);
  v_from timestamptz:=p_day::timestamp at time zone 'America/Sao_Paulo';
  v_to timestamptz:=(p_day+1)::timestamp at time zone 'America/Sao_Paulo';
  v_result jsonb;
begin
  if v_scope is null or p_day is null then raise exception 'store and day required' using errcode='22023'; end if;
  if not (select private.is_operator()) and not (select private.store_can('financeiro')) then raise exception 'access denied' using errcode='42501'; end if;
  select jsonb_build_object(
    'day',p_day,
    'sales',(select jsonb_build_object('count',count(*),'amount_cents',coalesce(sum(s.sale_amount_cents),0),'entry_cents',coalesce(sum(s.entry_cents),0))
      from public.sales s where s.store_id=v_scope and s.status<>'cancelled' and s.created_at>=v_from and s.created_at<v_to),
    'entries',(select coalesce(jsonb_agg(jsonb_build_object('method',x.method,'count',x.n,'amount_cents',x.cents)),'[]'::jsonb)
      from (select coalesce(s.entry_paid_method,'other') method,count(*) n,sum(s.entry_cents) cents from public.sales s
        where s.store_id=v_scope and s.entry_status='paid' and s.entry_paid_at>=v_from and s.entry_paid_at<v_to group by 1) x),
    'installments',(select coalesce(jsonb_agg(jsonb_build_object('method',x.method,'count',x.n,'amount_cents',x.cents)),'[]'::jsonb)
      from (select coalesce(i.paid_method,'other') method,count(*) n,sum(coalesce(i.paid_amount_cents,i.amount_cents)) cents from public.installments i
        where i.store_id=v_scope and i.status='paid' and i.paid_at>=v_from and i.paid_at<v_to group by 1) x),
    'agreement_installments',(select jsonb_build_object('count',count(*),'amount_cents',coalesce(sum(coalesce(a.paid_amount_cents,a.amount_cents)),0))
      from public.agreement_installments a where a.store_id=v_scope and a.status='paid' and a.paid_at>=v_from and a.paid_at<v_to),
    'retail_sales',(select jsonb_build_object(
      'count',count(*),'amount_cents',coalesce(sum(r.total_cents),0),
      'methods',(select coalesce(jsonb_agg(jsonb_build_object('method',m.payment_method,'count',m.n,'amount_cents',m.cents) order by m.payment_method),'[]'::jsonb)
        from (select payment_method,count(*) n,sum(total_cents) cents from public.store_retail_sales
          where store_id=v_scope and paid_at>=v_from and paid_at<v_to group by payment_method) m)
      ) from public.store_retail_sales r where r.store_id=v_scope and r.paid_at>=v_from and r.paid_at<v_to),
    'cancellations',(select jsonb_build_object('count',count(*),'amount_cents',coalesce(sum(s.sale_amount_cents),0)) from public.sales s
      where s.store_id=v_scope and s.status='cancelled' and exists(select 1 from public.audit_events e where e.store_id=v_scope
        and e.event_type='sale.cancelled' and e.created_at>=v_from and e.created_at<v_to and e.details->>'sale_id'=s.id::text)),
    'payouts_created',(select jsonb_build_object('count',count(*),'amount_cents',coalesce(sum(p.amount_cents),0)) from public.store_payouts p
      where p.store_id=v_scope and p.status<>'cancelled' and p.created_at>=v_from and p.created_at<v_to),
    'payouts_completed',(select jsonb_build_object('count',count(*),'amount_cents',coalesce(sum(p.amount_cents),0)) from public.store_payouts p
      where p.store_id=v_scope and p.status='completed' and p.completed_at>=v_from and p.completed_at<v_to),
    'sellers',(select coalesce(jsonb_agg(jsonb_build_object('name',x.name,'count',x.n,'amount_cents',x.cents) order by x.cents desc),'[]'::jsonb)
      from (select coalesce(m.display_name,u.email::text,'Sem vendedor') name,count(*) n,sum(s.sale_amount_cents) cents
        from public.sales s join public.applications ap on ap.id=s.application_id
        left join public.user_memberships m on m.user_id=ap.created_by and m.store_id=v_scope left join auth.users u on u.id=ap.created_by
        where s.store_id=v_scope and s.status<>'cancelled' and s.created_at>=v_from and s.created_at<v_to group by ap.created_by,1) x)
  ) into v_result;
  return v_result;
end; $$;
revoke all on function public.store_daily_cash(uuid,date) from public,anon;
grant execute on function public.store_daily_cash(uuid,date) to authenticated;
