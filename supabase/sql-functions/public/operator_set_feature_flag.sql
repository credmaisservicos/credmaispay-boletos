CREATE OR REPLACE FUNCTION public.operator_set_feature_flag(p_key text, p_state text, p_store_ids uuid[], p_expected_revision integer) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_flag public.feature_flags;
  v_before uuid[];
  v_units uuid[];
  v_changed_at timestamptz;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator admin required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_state is null or p_state not in ('off','pilot','on') or p_store_ids is null
    or (p_state='pilot') is distinct from (cardinality(p_store_ids)>0) then
    raise exception 'rollout state and units do not match' using errcode='22023';
  end if;
  select coalesce(array_agg(distinct u order by u),'{}') into v_units from unnest(p_store_ids) as t(u);
  if cardinality(v_units)<>(select count(*) from public.stores where active and id=any(v_units)) then
    raise exception 'all rollout units must be active' using errcode='22023';
  end if;
  select * into v_flag from public.feature_flags where key=p_key for update;
  if not found or p_expected_revision is distinct from v_flag.revision then
    raise exception 'feature rollout changed' using errcode='P4092';
  end if;
  select coalesce(array_agg(store_id order by store_id),'{}') into v_before from public.feature_flag_stores where flag_key=p_key;
  if v_flag.state=p_state and v_before=v_units then return true; end if;

  v_changed_at:=clock_timestamp();
  if p_key='metricas_de_uso' and p_state<>'on' then
    delete from private.product_draft_deadlines d
    where d.due_at>v_changed_at and (p_state='off' or not (d.store_id=any(v_units)));
  end if;
  update public.feature_flags set state=p_state,revision=revision+1,updated_at=v_changed_at where key=p_key;
  delete from public.feature_flag_stores where flag_key=p_key and store_id<>all(v_units);
  insert into public.feature_flag_stores(flag_key,store_id)
    select p_key,u from unnest(v_units) as t(u) on conflict do nothing;
  insert into public.security_events(actor_id,event_type,details) values ((select auth.uid()),'feature_flag.changed',
    jsonb_build_object('key',p_key,'before',jsonb_build_object('state',v_flag.state,'stores',v_before),
      'after',jsonb_build_object('state',p_state,'stores',v_units),'revision',v_flag.revision+1));
  return true;
end;
$$;
