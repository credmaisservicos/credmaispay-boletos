create function public.operator_customer_similarity_groups(p_page integer default 1,p_dismissed boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_count bigint; v_page integer; v_items jsonb;
begin
  if not (select private.operator_can('credit')) then raise exception 'credit permission required' using errcode='42501'; end if;
  select count(*) into v_count from private.customer_similarity_ready_groups g
  where (g.dismissed_at is not null)=coalesce(p_dismissed,false);
  v_page:=greatest(1,least(coalesce(p_page,1),greatest(1,ceil(v_count/20.0)::integer)));
  select coalesce(jsonb_agg(to_jsonb(x) order by x.reason,x.id),'[]'::jsonb) into v_items from (
    select g.id,g.reason,g.people,g.dismissed_at from private.customer_similarity_ready_groups g
    where (g.dismissed_at is not null)=coalesce(p_dismissed,false)
    order by g.reason,g.id offset (v_page-1)::bigint*20 limit 20
  ) x;
  return jsonb_build_object('page',v_page,'count',v_count,'items',v_items,
    'pending',exists(select 1 from private.customer_similarity_refresh_queue));
end $$;

create function public.operator_customer_similarity_comparison(p_group_id uuid,p_page integer default 1,p_application_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_group record; v_customer uuid; v_page integer; v_items jsonb;
begin
  if not (select private.operator_can('credit')) then raise exception 'credit permission required' using errcode='42501'; end if;
  select * into v_group from private.customer_similarity_ready_groups where id=p_group_id;
  if not found then return null; end if;
  select a.customer_id into v_customer from public.applications a where a.id=p_application_id and a.buyer_company is null;
  v_page:=greatest(1,least(coalesce(p_page,1),greatest(1,ceil(v_group.people/12.0)::integer)));
  with representatives as (
    select distinct on(c.cpf) c.id,c.cpf,c.full_name,st.name as store_name,(c.id is not distinct from v_customer) as subject
    from private.customer_similarity_signals s join public.customers c on c.id=s.customer_id
    join public.stores st on st.id=c.store_id and st.slug not like 'loja-teste-qa-%'
    where s.reason=v_group.reason and s.digest=v_group.digest and c.archived_at is null and c.full_name<>'Titular anonimizado'
    order by c.cpf,(c.id is not distinct from v_customer) desc,c.created_at desc,c.id
  )
  select coalesce(jsonb_agg(to_jsonb(m) order by m.subject desc,m.cpf),'[]'::jsonb) into v_items from (
    select * from representatives order by subject desc,cpf offset (v_page-1)::bigint*12 limit 12
  ) m;
  return jsonb_build_object('id',v_group.id,'revision',v_group.revision,'reason',v_group.reason,'count',v_group.people,'page',v_page,
    'dismissed_at',v_group.dismissed_at,'items',v_items);
end $$;

create function public.operator_customer_similarity_badges(p_application_ids uuid[])
returns table (application_id uuid,group_id uuid,reason text)
language plpgsql stable security definer set search_path='' as $$
begin
  if not (select private.operator_can('credit')) then raise exception 'credit permission required' using errcode='42501'; end if;
  if coalesce(cardinality(p_application_ids),0)>100 then raise exception 'too many records' using errcode='22023'; end if;
  return query select a.id,g.id,g.reason
  from public.applications a join private.customer_similarity_signals s on s.customer_id=a.customer_id
  join private.customer_similarity_ready_groups g on g.reason=s.reason and g.digest=s.digest and g.dismissed_at is null
  where a.id=any(p_application_ids) and a.buyer_company is null order by a.id,g.reason,g.id;
end $$;

create function public.operator_review_customer_similarity(p_group_id uuid,p_revision uuid,p_undo boolean default false)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_group record;
begin
  if not (select private.operator_can('credit')) then raise exception 'credit permission required' using errcode='42501'; end if;
  perform 1 from private.customer_similarity_groups g where g.id=p_group_id for update;
  select * into v_group from private.customer_similarity_ready_groups where id=p_group_id;
  if not found or v_group.revision is distinct from p_revision or p_undo is null then return false; end if;
  if p_undo then
    delete from private.customer_similarity_dismissals d where d.reason=v_group.reason and d.digest=v_group.digest;
    if not found then return true; end if;
    delete from public.similar_customer_dismissals d where d.reason=v_group.reason and
      private.customer_similarity_digest(d.reason,case when d.reason='telefone' then private.customer_similarity_phone(d.match_key)
        else regexp_replace(lower(btrim(d.match_key)),'[[:space:]]+',' ','g') end)=v_group.digest;
  else
    insert into private.customer_similarity_dismissals as d(reason,digest,people_proof,dismissed_by)
    values(v_group.reason,v_group.digest,v_group.people_proof,(select auth.uid()))
    on conflict(reason,digest) do update set people_proof=excluded.people_proof,dismissed_by=excluded.dismissed_by,created_at=now()
      where d.people_proof is not null and d.people_proof is distinct from excluded.people_proof;
    if not found then return true; end if;
  end if;
  insert into public.audit_events(actor_id,event_type,details)
  values((select auth.uid()),case when p_undo then 'customers.similar_restored' else 'customers.similar_dismissed' end,
    jsonb_build_object('group_id',p_group_id,'reason',v_group.reason));
  return true;
end $$;

-- Validate that the two records still belong to the group before an explicit, human-reviewed CPF link.
create function public.operator_link_customer_similarity(p_group_id uuid,p_customer_id uuid,p_other_customer_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_group record; v_first text; v_second text;
begin
  if not (select private.operator_can('credit')) then raise exception 'credit permission required' using errcode='42501'; end if;
  select * into v_group from private.customer_similarity_ready_groups where id=p_group_id and dismissed_at is null;
  if not found or p_customer_id is not distinct from p_other_customer_id then return false; end if;
  select max(c.cpf) filter(where c.id=p_customer_id),max(c.cpf) filter(where c.id=p_other_customer_id) into v_first,v_second
  from public.customers c join private.customer_similarity_signals s on s.customer_id=c.id and s.reason=v_group.reason and s.digest=v_group.digest
  where c.id in(p_customer_id,p_other_customer_id) and c.archived_at is null and c.full_name<>'Titular anonimizado';
  if v_first is null or v_second is null or v_first=v_second then return false; end if;
  insert into public.cpf_identity_links(cpf_a,cpf_b,created_by,reason)
  values(least(v_first,v_second),greatest(v_first,v_second),(select auth.uid()),'Documentos conferidos após sinal de cadastro parecido');
  insert into public.audit_events(actor_id,event_type,details)
  values((select auth.uid()),'customers.similar_linked',jsonb_build_object('group_id',p_group_id,'customer_id',p_customer_id,'other_customer_id',p_other_customer_id));
  return true;
end $$;

-- The previous operator client can still dismiss phone/name groups. Mirror those decisions in the index.
create function private.customer_similarity_legacy_review()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_row public.similar_customer_dismissals; v_digest bytea;
begin
  v_row:=case when tg_op='DELETE' then old else new end;
  v_digest:=private.customer_similarity_digest(v_row.reason,case when v_row.reason='telefone' then private.customer_similarity_phone(v_row.match_key)
    else regexp_replace(lower(btrim(v_row.match_key)),'[[:space:]]+',' ','g') end);
  if tg_op='DELETE' then
    delete from private.customer_similarity_dismissals where reason=v_row.reason and digest=v_digest and people_proof is null;
  else
    insert into private.customer_similarity_dismissals(reason,digest,dismissed_by,created_at)
    values(v_row.reason,v_digest,v_row.dismissed_by,v_row.created_at) on conflict do nothing;
  end if;
  return null;
end $$;
revoke all on function private.customer_similarity_legacy_review() from public,anon,authenticated,service_role;
create trigger customer_similarity_legacy_review after insert or delete on public.similar_customer_dismissals
  for each row execute function private.customer_similarity_legacy_review();

-- Preserve the old two-signal RPC shape for lagging clients, using the same bounded index.
create or replace function public.operator_similar_customers()
returns table (reason text,match_key text,customers jsonb)
language plpgsql stable security definer set search_path='' as $$
begin
  if not (select private.operator_can('credit')) then raise exception 'credit permission required' using errcode='42501'; end if;
  return query with groups as materialized (
    select g.reason,g.digest from private.customer_similarity_ready_groups g
    where g.reason in ('telefone','nome') and g.dismissed_at is null order by g.reason,g.id limit 300
  )
  select g.reason,m.match_key,m.customers from groups g cross join lateral (
    select min(case when g.reason='telefone' then private.customer_similarity_phone(c.phone)
      else regexp_replace(lower(btrim(c.full_name)),'[[:space:]]+',' ','g')||' · '||c.birth_date::text end) as match_key,
      jsonb_agg(jsonb_build_object('id',c.id,'cpf',c.cpf,'full_name',c.full_name,'store_name',st.name) order by c.cpf,c.id) as customers
    from private.customer_similarity_signals s join public.customers c on c.id=s.customer_id
    join public.stores st on st.id=c.store_id and st.slug not like 'loja-teste-qa-%'
    where s.reason=g.reason and s.digest=g.digest and c.archived_at is null and c.full_name<>'Titular anonimizado'
  ) m order by g.reason,m.match_key;
end $$;

revoke all on function public.operator_customer_similarity_groups(integer,boolean),public.operator_customer_similarity_comparison(uuid,integer,uuid),
  public.operator_customer_similarity_badges(uuid[]),public.operator_review_customer_similarity(uuid,uuid,boolean),public.operator_link_customer_similarity(uuid,uuid,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.operator_customer_similarity_groups(integer,boolean),public.operator_customer_similarity_comparison(uuid,integer,uuid),
  public.operator_customer_similarity_badges(uuid[]),public.operator_review_customer_similarity(uuid,uuid,boolean),public.operator_link_customer_similarity(uuid,uuid,uuid)
  to authenticated;

alter policy similar_customer_dismissals_read on public.similar_customer_dismissals using ((select private.operator_can('credit')));

notify pgrst,'reload schema';
