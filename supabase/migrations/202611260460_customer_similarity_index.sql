-- Index-only signals. Read paths never receive the matching values or the private signing key.
create table private.customer_similarity_key (
  singleton boolean primary key default true check (singleton),
  key bytea not null check (octet_length(key)=32)
);
insert into private.customer_similarity_key(key) values(extensions.gen_random_bytes(32));

create table private.customer_similarity_refresh_queue (
  customer_id uuid primary key,
  queued_at timestamptz not null default clock_timestamp()
);
create index customer_similarity_refresh_order_idx on private.customer_similarity_refresh_queue(queued_at,customer_id);

-- No customer foreign key: an old digest must survive a deletion until its group's count is reconciled.
-- The queue tombstone and live-customer checks ensure the deleted record is immediately hidden.
create table private.customer_similarity_signals (
  customer_id uuid not null,
  reason text not null check (reason in ('telefone','email','endereco','nome')),
  digest bytea not null check (octet_length(digest)=32),
  primary key (customer_id,reason)
);
create index customer_similarity_membership_idx on private.customer_similarity_signals(reason,digest,customer_id);

create table private.customer_similarity_groups (
  id uuid primary key default gen_random_uuid(),
  revision uuid not null default gen_random_uuid(),
  reason text not null check (reason in ('telefone','email','endereco','nome')),
  digest bytea not null check (octet_length(digest)=32),
  people integer not null check (people>=2),
  people_proof bytea not null check (octet_length(people_proof)=32),
  unique(reason,digest)
);

create table private.customer_similarity_dismissals (
  reason text not null check (reason in ('telefone','email','endereco','nome')),
  digest bytea not null check (octet_length(digest)=32),
  people_proof bytea check (people_proof is null or octet_length(people_proof)=32),
  dismissed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key(reason,digest)
);

alter table private.customer_similarity_key enable row level security;
alter table private.customer_similarity_refresh_queue enable row level security;
alter table private.customer_similarity_signals enable row level security;
alter table private.customer_similarity_groups enable row level security;
alter table private.customer_similarity_dismissals enable row level security;
create policy customer_similarity_key_private on private.customer_similarity_key for all using (false);
create policy customer_similarity_queue_private on private.customer_similarity_refresh_queue for all using (false);
create policy customer_similarity_signals_private on private.customer_similarity_signals for all using (false);
create policy customer_similarity_groups_private on private.customer_similarity_groups for all using (false);
create policy customer_similarity_dismissals_private on private.customer_similarity_dismissals for all using (false);
revoke all on private.customer_similarity_key,private.customer_similarity_refresh_queue,private.customer_similarity_signals,
  private.customer_similarity_groups,private.customer_similarity_dismissals from public,anon,authenticated,service_role;

create function private.customer_similarity_digest(p_reason text,p_value text)
returns bytea language sql stable strict set search_path='' as $$
  select extensions.hmac(convert_to(p_reason||':'||p_value,'UTF8'),k.key,'sha256') from private.customer_similarity_key k where k.singleton
$$;

create function private.customer_similarity_phone(p_phone text)
returns text language sql immutable strict set search_path='' as $$
  select regexp_replace(regexp_replace(p_phone,'\D','','g'),'^55([0-9]{10,11})$','\1')
$$;

create function private.customer_similarity_enqueue()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into private.customer_similarity_refresh_queue(customer_id)
  values(case when tg_op='DELETE' then old.id else new.id end)
  on conflict(customer_id) do update set queued_at=excluded.queued_at;
  return null;
end $$;

create trigger customer_similarity_enqueue after insert or update of phone,email,postal_code,address_number,full_name,birth_date,archived_at,cpf or delete
  on public.customers for each row execute function private.customer_similarity_enqueue();

insert into private.customer_similarity_refresh_queue(customer_id)
select c.id from public.customers c join public.stores s on s.id=c.store_id
where c.archived_at is null and c.full_name<>'Titular anonimizado' and s.slug not like 'loja-teste-qa-%';

-- Keep previous decisions about a shared phone or a name and date of birth without copying the clear value.
insert into private.customer_similarity_dismissals(reason,digest,dismissed_by,created_at)
select d.reason,private.customer_similarity_digest(d.reason,case when d.reason='telefone' then private.customer_similarity_phone(d.match_key)
  else regexp_replace(lower(btrim(d.match_key)),'[[:space:]]+',' ','g') end),d.dismissed_by,d.created_at
from public.similar_customer_dismissals d on conflict do nothing;

revoke all on function private.customer_similarity_digest(text,text),private.customer_similarity_phone(text),private.customer_similarity_enqueue()
  from public,anon,authenticated,service_role;

create function public.refresh_customer_similarity_signals(p_limit integer default 100)
returns integer language plpgsql security definer set search_path='' as $$
declare v_ids uuid[]; v_previous jsonb;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if not pg_try_advisory_xact_lock(hashtextextended('customer-similarity-refresh',0)) then return 0; end if;
  select array_agg(q.customer_id) into v_ids from (
    select c.customer_id from private.customer_similarity_refresh_queue c order by c.queued_at,c.customer_id
    limit least(greatest(coalesce(p_limit,100),1),200) for update skip locked
  ) q;
  if v_ids is null then return 0; end if;
  select coalesce(jsonb_agg(distinct jsonb_build_object('reason',s.reason,'digest',encode(s.digest,'hex'))),'[]'::jsonb) into v_previous
  from private.customer_similarity_signals s where s.customer_id=any(v_ids);
  delete from private.customer_similarity_signals s where s.customer_id=any(v_ids);

  insert into private.customer_similarity_signals(customer_id,reason,digest)
  select c.id,v.reason,private.customer_similarity_digest(v.reason,v.value)
  from public.customers c join public.stores st on st.id=c.store_id and st.slug not like 'loja-teste-qa-%'
  cross join lateral (select private.customer_similarity_phone(c.phone) as phone,lower(trim(c.email)) as email,
    regexp_replace(coalesce(c.postal_code,''),'\D','','g') as cep,upper(regexp_replace(coalesce(c.address_number,''),'[[:space:]]','','g')) as number) n
  cross join lateral (values
    ('telefone',case when n.phone ~ '^[1-9][0-9]{9,10}$' then n.phone end),
    ('email',case when n.email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' and n.email !~ '\.invalid$' then n.email end),
    ('endereco',case when n.cep ~ '^[0-9]{8}$' and n.cep<>'00000000' and n.number ~ '^[0-9]{1,8}[A-Z]?$' and n.number !~ '^0+[A-Z]?$' then n.cep||':'||n.number end),
    ('nome',case when c.birth_date is not null then regexp_replace(lower(btrim(c.full_name)),'[[:space:]]+',' ','g')||' · '||c.birth_date::text end)
  ) v(reason,value)
  where c.id=any(v_ids) and c.archived_at is null and c.full_name<>'Titular anonimizado' and v.value is not null;

  -- Recount only affected digest groups. Matching rows of the same CPF do not create a signal.
  with touched as materialized (
    select j.reason,decode(j.digest,'hex') as digest from jsonb_to_recordset(v_previous) j(reason text,digest text)
    union select s.reason,s.digest from private.customer_similarity_signals s where s.customer_id=any(v_ids)
  ), counts as materialized (
    select t.reason,t.digest,count(distinct c.cpf)::integer as people,
      private.customer_similarity_digest('members',string_agg(distinct c.cpf,':' order by c.cpf)) as people_proof
    from touched t left join private.customer_similarity_signals s on s.reason=t.reason and s.digest=t.digest
    left join public.customers c on c.id=s.customer_id and c.archived_at is null and c.full_name<>'Titular anonimizado'
    group by t.reason,t.digest
  ), upserted as (
    insert into private.customer_similarity_groups as g(reason,digest,people,people_proof)
    select x.reason,x.digest,x.people,x.people_proof from counts x where x.people>=2
    on conflict(reason,digest) do update set people=excluded.people,people_proof=excluded.people_proof,revision=gen_random_uuid()
      where g.people_proof is distinct from excluded.people_proof
  )
  delete from private.customer_similarity_groups g using counts x where g.reason=x.reason and g.digest=x.digest and x.people<2;

  delete from private.customer_similarity_refresh_queue q where q.customer_id=any(v_ids);
  return cardinality(v_ids);
end $$;
revoke all on function public.refresh_customer_similarity_signals(integer) from public,anon,authenticated,service_role;
grant execute on function public.refresh_customer_similarity_signals(integer) to service_role;

-- Suppress groups that have a queued update instead of displaying an out-of-date association.
create view private.customer_similarity_ready_groups as
select g.id,g.revision,g.reason,g.digest,g.people,g.people_proof,d.created_at as dismissed_at
from private.customer_similarity_groups g
left join private.customer_similarity_dismissals d on d.reason=g.reason and d.digest=g.digest and (d.people_proof is null or d.people_proof=g.people_proof)
where not exists (
  select 1 from private.customer_similarity_signals s join private.customer_similarity_refresh_queue q on q.customer_id=s.customer_id
  where s.reason=g.reason and s.digest=g.digest
);
revoke all on private.customer_similarity_ready_groups from public,anon,authenticated,service_role;

notify pgrst,'reload schema';
