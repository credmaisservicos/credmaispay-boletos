create function public.operator_settings_history(p_scope text default '', p_actor uuid default null, p_page integer default 1)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_result jsonb;
  v_page integer := greatest(1,least(coalesce(p_page,1),1000000));
begin
  if not (select private.operator_can('admin')) then
    raise exception 'admin required' using errcode = '42501';
  end if;
  if coalesce(p_scope,'') not in ('','platform','store') then
    raise exception 'invalid settings scope' using errcode = '22023';
  end if;

  with events as materialized (
    select s.id,s.actor_id,s.event_type,s.created_at,s.details,null::uuid as store_id
    from public.security_events s
    where coalesce(p_scope,'') in ('','platform') and (p_actor is null or s.actor_id=p_actor)
      and (s.event_type='contract.template_saved' or (s.event_type='settings.changed'
        and exists(select 1 from jsonb_each(case when jsonb_typeof(s.details)='object' then s.details else '{}'::jsonb end) item
          where jsonb_typeof(item.value)='object' and item.value ?& array['de','para'])))
    union all
    select a.id,a.actor_id,a.event_type,a.created_at,a.details,a.store_id
    from public.audit_events a
    where coalesce(p_scope,'') in ('','store') and (p_actor is null or a.actor_id=p_actor)
      and a.event_type in ('store.fees_changed','store.credit_portfolio_changed')
  ), listed as (
    select * from events order by created_at desc, id desc limit 30 offset ((v_page-1)*30)
  )
  select jsonb_build_object('count',(select count(*) from events),'items',coalesce(
    jsonb_agg(jsonb_build_object('id',e.id,'actor_id',e.actor_id,'event_type',e.event_type,'created_at',e.created_at,
      'details',e.details,'unit_name',s.name) order by e.created_at desc,e.id desc),'[]'::jsonb))
  into v_result from listed e left join public.stores s on s.id=e.store_id;

  return v_result;
end $$;

revoke all on function public.operator_settings_history(text,uuid,integer) from public,anon;
grant execute on function public.operator_settings_history(text,uuid,integer) to authenticated;
