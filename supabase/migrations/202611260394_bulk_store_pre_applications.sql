create function public.bulk_store_pre_applications(p_ids uuid[], p_action text, p_user_id uuid default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  v_id uuid;
  v_count integer := coalesce(cardinality(p_ids),0);
begin
  if v_count not between 1 and 50 or v_count <> (select count(distinct id) from unnest(p_ids) ids(id))
    or p_action is null or p_action not in ('assign','discard')
    or (p_action='assign') <> (p_user_id is not null) then
    raise exception 'invalid batch' using errcode='22023';
  end if;
  if v_store is null or not (select private.store_can('propostas_ler'))
    or not (select private.store_can(case when p_action='assign' then 'propostas_atribuir' else 'propostas_complementar' end)) then
    raise exception 'batch permission required' using errcode='42501';
  end if;

  for v_id in select id from unnest(p_ids) ids(id) order by id loop
    if not (select private.pre_application_visible(v_id)) then
      raise exception 'batch not available' using errcode='42501';
    end if;
    perform 1 from public.pre_applications f
    where f.id=v_id and f.store_id=v_store and f.status in ('new','opened')
      and not exists (
        select 1 from public.customers c join public.applications a on a.customer_id=c.id and a.store_id=c.store_id
        where c.store_id=f.store_id and c.cpf=f.cpf and a.submitted_at>=f.created_at
      ) for update of f;
    if not found then raise exception 'batch not available' using errcode='P0002'; end if;
    if p_action='assign' then
      perform public.assign_store_pre_application(v_id,p_user_id);
    else
      perform public.set_pre_application_status(v_id,'discarded');
    end if;
  end loop;

  if p_action='discard' then
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v_store,(select auth.uid()),'pre_application.bulk_discarded',jsonb_build_object('ids',p_ids,'count',v_count));
  end if;
  return v_count;
end;
$$;
revoke all on function public.bulk_store_pre_applications(uuid[],text,uuid) from public, anon;
grant execute on function public.bulk_store_pre_applications(uuid[],text,uuid) to authenticated;
