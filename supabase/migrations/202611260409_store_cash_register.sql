create table public.store_cash_sessions (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  opened_at timestamptz not null,
  closed_at timestamptz check (closed_at is null or closed_at>=opened_at),
  opening_cents bigint not null check (opening_cents>=0),
  unique (id,store_id)
);
create unique index store_cash_one_open_idx on public.store_cash_sessions(store_id) where closed_at is null;
alter table public.store_cash_sessions enable row level security;
create policy store_cash_sessions_own_read on public.store_cash_sessions for select to authenticated
  using (store_id=(select private.current_store_id()) and (select private.store_can('caixa_ler')));
revoke all on public.store_cash_sessions from public,anon,authenticated,service_role;

create table public.store_cash_movements (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  session_id uuid not null,
  request_key uuid not null,
  actor_id uuid not null references auth.users(id),
  kind text not null check (kind in ('open','supply','expense','withdrawal','close')),
  amount_cents bigint not null check (amount_cents>=0),
  reason text check (reason is null or length(reason) between 3 and 400),
  expected_cents bigint,
  difference_cents bigint,
  revision bigint,
  happened_at timestamptz not null,
  foreign key (session_id,store_id) references public.store_cash_sessions(id,store_id),
  unique (store_id,request_key),
  check ((kind='close' and expected_cents is not null and difference_cents=amount_cents-expected_cents and difference_cents is not null and revision>=0 and revision is not null)
    or (kind<>'close' and expected_cents is null and difference_cents is null and revision is null)),
  check (kind in ('open','close') or (reason is not null and amount_cents>0))
);
create index store_cash_movements_date_idx on public.store_cash_movements(store_id,happened_at desc,id desc);
create index store_cash_movements_session_idx on public.store_cash_movements(session_id,store_id);
create unique index store_cash_movements_one_boundary_idx on public.store_cash_movements(session_id,kind) where kind in ('open','close');
alter table public.store_cash_movements enable row level security;
create policy store_cash_movements_own_read on public.store_cash_movements for select to authenticated
  using (store_id=(select private.current_store_id()) and (select private.store_can('caixa_ler')));
revoke all on public.store_cash_movements from public,anon,authenticated,service_role;

alter table public.store_retail_sales
  add column cash_session_id uuid,
  add column cash_recorded_at timestamptz,
  add constraint store_retail_sales_cash_session_fk foreign key (cash_session_id,store_id) references public.store_cash_sessions(id,store_id),
  add constraint store_retail_sales_cash_session_shape check ((cash_session_id is null and cash_recorded_at is null)
    or (cash_session_id is not null and cash_recorded_at is not null and payment_method='cash'));
create index store_retail_sales_cash_session_idx on public.store_retail_sales(cash_session_id,store_id) where cash_session_id is not null;
create index store_retail_sales_cash_date_idx on public.store_retail_sales(store_id,cash_recorded_at desc,id desc) where cash_session_id is not null;

create function private.store_cash_register_lock(p_store uuid)
returns void language sql volatile set search_path='' as $$
  select pg_advisory_xact_lock(hashtextextended('store-cash-register:'||p_store::text,0));
$$;

-- Retail cash registration and opening/closing take the same unit lock. The link is set only at insertion.
create function private.link_store_retail_cash_session()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  new.cash_session_id:=null;
  new.cash_recorded_at:=null;
  if new.payment_method='cash' then
    perform private.store_cash_register_lock(new.store_id);
    select id into new.cash_session_id from public.store_cash_sessions where store_id=new.store_id and closed_at is null;
    if new.cash_session_id is not null then new.cash_recorded_at:=clock_timestamp(); end if;
  end if;
  return new;
end;
$$;
create trigger store_retail_sales_link_cash_session before insert on public.store_retail_sales
  for each row execute function private.link_store_retail_cash_session();

create function private.store_cash_register_balance(p_store uuid,p_session uuid,p_opening bigint)
returns table(sales_cents bigint,expected_cents bigint,revision bigint)
language sql stable set search_path='' as $$
  select s.cents,(p_opening+s.cents+m.net)::bigint,s.entries+m.entries
  from (select coalesce(sum(total_cents),0)::bigint as cents,count(*) entries from public.store_retail_sales
    where store_id=p_store and cash_session_id=p_session) s
  cross join (select coalesce(sum(case when kind='supply' then amount_cents else -amount_cents end),0)::bigint as net,count(*) entries
    from public.store_cash_movements where store_id=p_store and session_id=p_session and kind in ('supply','expense','withdrawal')) m;
$$;

create function public.store_cash_register_record(p_store uuid,p_session uuid,p_request_key uuid,p_kind text,p_amount_cents bigint,p_reason text,p_revision bigint)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  v_store uuid:=private.store_module_access('caixa_ler');
  v_actor uuid:=(select auth.uid());
  v_reason text:=nullif(btrim(p_reason),'');
  v_now timestamptz;
  v_session public.store_cash_sessions;
  v_existing public.store_cash_movements;
  v_revision bigint;
  v_expected bigint;
  v_difference bigint;
  v_id uuid;
begin
  if v_actor is null or p_store is distinct from v_store or not (select private.store_can('caixa_lancar'))
    or coalesce(public.store_billing_block(v_store),true) then raise exception 'cash register write access required' using errcode='42501'; end if;
  if p_request_key is null or p_kind is null or p_kind not in ('open','supply','expense','withdrawal','close')
    or p_amount_cents is null or p_amount_cents not between 0 and 99999999999
    or (v_reason is not null and length(v_reason) not between 3 and 400)
    or (p_kind not in ('open','close') and (p_amount_cents=0 or v_reason is null))
    or (p_kind='open')<>(p_session is null) or (p_kind='close')<>(p_revision is not null) or p_revision<0 then
    raise exception 'invalid cash register operation' using errcode='22023';
  end if;
  perform private.store_cash_register_lock(v_store);
  select * into v_existing from public.store_cash_movements where store_id=v_store and request_key=p_request_key;
  if found then
    if v_existing.actor_id is distinct from v_actor or v_existing.kind is distinct from p_kind
      or (p_kind<>'open' and v_existing.session_id is distinct from p_session) or v_existing.amount_cents is distinct from p_amount_cents
      or v_existing.reason is distinct from v_reason or v_existing.revision is distinct from p_revision then
      raise exception 'cash register request payload changed' using errcode='P2001';
    end if;
    return v_existing.id;
  end if;
  select * into v_session from public.store_cash_sessions where store_id=v_store and closed_at is null;
  v_now:=clock_timestamp();
  if p_kind='open' then
    if v_session.id is not null then raise exception 'cash session already open' using errcode='55000'; end if;
    insert into public.store_cash_sessions(store_id,opened_at,opening_cents) values(v_store,v_now,p_amount_cents) returning * into v_session;
  elsif v_session.id is distinct from p_session then
    raise exception 'cash session no longer open' using errcode='55000';
  end if;
  if p_kind in ('expense','withdrawal','close') then
    select b.expected_cents,b.revision into v_expected,v_revision from private.store_cash_register_balance(v_store,v_session.id,v_session.opening_cents) b;
    if p_kind='close' then
      if v_revision is distinct from p_revision then raise exception 'cash changed since count' using errcode='P4091'; end if;
      v_difference:=p_amount_cents-v_expected;
      if v_difference<>0 and v_reason is null then raise exception 'cash difference requires a reason' using errcode='22023'; end if;
      update public.store_cash_sessions set closed_at=v_now where id=v_session.id and store_id=v_store;
    elsif p_amount_cents>v_expected then
      raise exception 'cash operation exceeds drawer balance' using errcode='23514';
    end if;
  end if;
  insert into public.store_cash_movements(store_id,session_id,request_key,actor_id,kind,amount_cents,reason,expected_cents,difference_cents,revision,happened_at)
    values(v_store,v_session.id,p_request_key,v_actor,p_kind,p_amount_cents,v_reason,case when p_kind='close' then v_expected end,v_difference,p_revision,v_now)
    returning id into v_id;
  insert into public.audit_events(store_id,actor_id,event_type,details) values(v_store,v_actor,'store_cash.'||p_kind,
    jsonb_strip_nulls(jsonb_build_object('session_id',v_session.id,'movement_id',v_id,'amount_cents',p_amount_cents,
      'expected_cents',case when p_kind='close' then v_expected end,'difference_cents',v_difference)));
  return v_id;
end;
$$;

create function public.store_cash_register(p_from date,p_to date,p_page integer,p_export boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_store uuid:=private.store_module_access('caixa_ler');
  v_from timestamptz;
  v_to timestamptz;
  v_active jsonb;
begin
  if coalesce(public.store_billing_block(v_store),true) or (p_export and not (select private.store_can('financeiro_exportar'))) then
    raise exception 'cash register read access required' using errcode='42501';
  end if;
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) or p_from<date '0001-01-01' or p_from>p_to
    or p_to>(now() at time zone 'America/Sao_Paulo')::date or p_page is null or p_page not between 1 and 1000000 or p_export is null then
    raise exception 'invalid cash register period' using errcode='22023';
  end if;
  v_from:=p_from::timestamp at time zone 'America/Sao_Paulo';
  v_to:=(p_to+1)::timestamp at time zone 'America/Sao_Paulo';
  select jsonb_build_object('id',s.id,'opening_cents',s.opening_cents,'opened_at',s.opened_at,'sales_cents',b.sales_cents,
    'expected_cents',b.expected_cents,'revision',b.revision) into v_active from public.store_cash_sessions s
  cross join lateral private.store_cash_register_balance(v_store,s.id,s.opening_cents) b where s.store_id=v_store and s.closed_at is null;
  return (
    with ledger as materialized (
      select id,session_id,kind,happened_at,amount_cents,reason,expected_cents,difference_cents from public.store_cash_movements
        where store_id=v_store and happened_at>=v_from and happened_at<v_to
      union all
      select id,cash_session_id,'retail_sale',cash_recorded_at,total_cents,null,null,null from public.store_retail_sales
        where store_id=v_store and cash_session_id is not null and cash_recorded_at>=v_from and cash_recorded_at<v_to
    ), totals as (
      select count(*) n,case when p_export then 1 else least(p_page,greatest(1,(count(*)+49)/50)) end page from ledger
    ), chosen as (
      select * from ledger order by happened_at desc,id desc limit (case when p_export then null else 50 end)
        offset (select (page-1)*50 from totals)
    ) select jsonb_build_object('active',v_active,'count',t.n,'page',t.page,
      'rows',coalesce((select jsonb_agg(to_jsonb(c) order by c.happened_at desc,c.id desc) from chosen c),'[]'::jsonb)) from totals t
  );
end;
$$;

revoke all on function private.store_cash_register_lock(uuid),private.link_store_retail_cash_session(),
  private.store_cash_register_balance(uuid,uuid,bigint),public.store_cash_register_record(uuid,uuid,uuid,text,bigint,text,bigint),
  public.store_cash_register(date,date,integer,boolean) from public,anon,authenticated,service_role;
grant execute on function public.store_cash_register_record(uuid,uuid,uuid,text,bigint,text,bigint),
  public.store_cash_register(date,date,integer,boolean) to authenticated;
notify pgrst,'reload schema';
