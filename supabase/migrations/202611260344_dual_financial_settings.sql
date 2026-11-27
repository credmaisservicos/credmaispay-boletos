alter table private.dual_approvals alter column store_id drop not null;
alter table private.dual_approvals add constraint dual_approvals_setting_scope
  check(store_id is not null or action like 'setting:%');

create function private.require_settings_confirmation()
returns void language plpgsql set search_path='' as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'administrator required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
end;
$$;

create function private.settings_values_for_review(p_store uuid,p_keys jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare v_current jsonb;
begin
  if p_store is null then
    select to_jsonb(s) into strict v_current from public.platform_settings s where singleton for update;
  else
    select to_jsonb(s) into strict v_current from public.stores s where id=p_store for update;
  end if;
  if exists(select 1 from jsonb_object_keys(p_keys) k(key) where not (v_current ? k.key)) then
    raise exception 'invalid setting' using errcode='22023';
  end if;
  return (select jsonb_object_agg(k.key,v_current->k.key) from jsonb_object_keys(p_keys) k(key));
end;
$$;

create function private.request_financial_settings(p_area text,p_store uuid,p_after jsonb,p_event uuid default null)
returns text language plpgsql set search_path='' as $$
declare
  v_object uuid:=coalesce(p_store,'00000000-0000-0000-0000-000000000000');
  v_actor uuid:=(select auth.uid());
  v_action text:='setting:'||p_area;
  v_before jsonb;
  v_snapshot jsonb;
  v_request uuid;
begin
  perform private.require_settings_confirmation();
  v_before:=private.settings_values_for_review(p_store,p_after);
  if v_before=p_after then return 'unchanged'; end if;
  if exists(select 1 from private.dual_approvals q where q.action=v_action and q.object_id=v_object
    and q.approved_at is null and q.invalidated_at is null) then return 'awaiting_second'; end if;
  v_snapshot:=jsonb_build_object('before',v_before,'after',p_after,'event_id',p_event);
  insert into private.dual_approvals(action,object_id,store_id,amount_cents,snapshot_sha256,requested_by,review_details)
  values(v_action,v_object,p_store,0,encode(extensions.digest(v_snapshot::text,'sha256'),'hex'),v_actor,v_snapshot)
  returning id into v_request;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(p_store,v_actor,'finance.dual_approval_requested',
    jsonb_build_object('request_id',v_request,'action',v_action,'before',v_before,'after',p_after,'event_id',p_event));
  return 'awaiting_second';
end;
$$;

alter function public.set_default_payment_rates(integer,integer,integer) set schema private;
alter function public.set_platform_fees(integer,bigint,bigint,integer,integer) set schema private;
alter function public.set_collection_policy(integer,integer,integer,integer[]) set schema private;
alter function public.set_store_fees_with_setup(uuid,integer,bigint,bigint) set schema private;
alter function public.set_agreement_max_discount(integer) set schema private;
alter function public.set_auto_approval(boolean,bigint,integer) set schema private;
alter function public.revert_platform_settings(uuid,text[]) set schema private;
revoke all on function private.set_default_payment_rates(integer,integer,integer),private.set_platform_fees(integer,bigint,bigint,integer,integer),
  private.set_collection_policy(integer,integer,integer,integer[]),private.set_store_fees_with_setup(uuid,integer,bigint,bigint),
  private.set_agreement_max_discount(integer),private.set_auto_approval(boolean,bigint,integer),private.revert_platform_settings(uuid,text[])
  from public,anon,authenticated,service_role;
drop function public.set_default_addon_rate(integer);
drop function public.set_store_fees(uuid,integer,bigint);

create function public.set_default_payment_rates(p_monthly_rate_bps integer,p_weekly_rate_bps integer,p_fortnightly_rate_bps integer)
returns text language plpgsql security definer set search_path='' as $$
begin
  perform private.require_settings_confirmation();
  if p_monthly_rate_bps is null or p_monthly_rate_bps not between 0 and 10000
    or p_weekly_rate_bps is null or p_weekly_rate_bps not between 0 and 10000
    or p_fortnightly_rate_bps is null or p_fortnightly_rate_bps not between 0 and 10000 then
    raise exception 'rates must be between 0 and 100 percent' using errcode='22023';
  end if;
  return private.request_financial_settings('rates',null,jsonb_build_object('default_addon_rate_bps',p_monthly_rate_bps,
    'default_weekly_rate_bps',p_weekly_rate_bps,'default_fortnightly_rate_bps',p_fortnightly_rate_bps));
end;
$$;

create function public.set_default_addon_rate(p_rate_bps integer)
returns text language plpgsql security definer set search_path='' as $$
declare v public.platform_settings;
begin
  perform private.require_settings_confirmation();
  select * into strict v from public.platform_settings where singleton for update;
  return public.set_default_payment_rates(p_rate_bps,v.default_weekly_rate_bps,v.default_fortnightly_rate_bps);
end;
$$;

create function public.set_platform_fees(p_commission_rate_bps integer,p_monthly_fee_cents bigint,p_setup_fee_cents bigint,
  p_trial_days integer,p_setup_block_days integer)
returns text language plpgsql security definer set search_path='' as $$
begin
  perform private.require_settings_confirmation();
  if p_commission_rate_bps is null or p_commission_rate_bps not between 0 and 10000
    or p_monthly_fee_cents is null or p_monthly_fee_cents not between 0 and 10000000
    or p_setup_fee_cents is null or p_setup_fee_cents not between 0 and 10000000
    or p_trial_days is null or p_trial_days not between 0 and 365
    or p_setup_block_days is null or p_setup_block_days not between 0 and 90 then
    raise exception 'invalid fee settings' using errcode='22023';
  end if;
  return private.request_financial_settings('tariffs',null,jsonb_build_object('commission_rate_bps',p_commission_rate_bps,
    'monthly_fee_cents',p_monthly_fee_cents,'setup_fee_cents',p_setup_fee_cents,'trial_days',p_trial_days,'setup_block_days',p_setup_block_days));
end;
$$;

create function public.set_collection_policy(p_late_fee_bps integer,p_late_interest_monthly_bps integer,p_reminder_days_before integer,
  p_overdue_reminder_days integer[])
returns text language plpgsql security definer set search_path='' as $$
declare v public.platform_settings; v_days integer[];
begin
  perform private.require_settings_confirmation();
  if p_late_fee_bps is null or p_late_fee_bps not between 0 and 200
    or p_late_interest_monthly_bps is null or p_late_interest_monthly_bps not between 0 and 100
    or p_reminder_days_before is null or p_reminder_days_before not between 0 and 10
    or coalesce(cardinality(p_overdue_reminder_days),0)>5
    or exists(select 1 from unnest(p_overdue_reminder_days) d where d is null or d not between 1 and 60) then
    raise exception 'invalid collection policy' using errcode='22023';
  end if;
  select * into strict v from public.platform_settings where singleton for update;
  select coalesce(array_agg(distinct d order by d),'{}') into v_days from unnest(p_overdue_reminder_days) d;
  if (v.late_fee_bps,v.late_interest_monthly_bps)=(p_late_fee_bps,p_late_interest_monthly_bps) then
    perform private.set_collection_policy(p_late_fee_bps,p_late_interest_monthly_bps,p_reminder_days_before,v_days);
    return 'approved';
  end if;
  return private.request_financial_settings('collection',null,jsonb_build_object('late_fee_bps',p_late_fee_bps,
    'late_interest_monthly_bps',p_late_interest_monthly_bps,'reminder_days_before',p_reminder_days_before,'overdue_reminder_days',v_days));
end;
$$;

create function public.set_store_fees_with_setup(p_store_id uuid,p_commission_rate_bps integer,p_monthly_fee_cents bigint,p_setup_fee_cents bigint)
returns text language plpgsql security definer set search_path='' as $$
begin
  perform private.require_settings_confirmation();
  if p_store_id is null or (p_commission_rate_bps is not null and p_commission_rate_bps not between 0 and 10000)
    or (p_monthly_fee_cents is not null and p_monthly_fee_cents<0)
    or (p_setup_fee_cents is not null and p_setup_fee_cents not between 0 and 10000000) then
    raise exception 'invalid store fee' using errcode='22023';
  end if;
  return private.request_financial_settings('unit_tariffs',p_store_id,jsonb_build_object('commission_rate_bps',p_commission_rate_bps,
    'monthly_fee_cents',p_monthly_fee_cents,'setup_fee_cents',p_setup_fee_cents));
end;
$$;

create function public.set_store_fees(p_store_id uuid,p_commission_rate_bps integer,p_monthly_fee_cents bigint)
returns text language plpgsql security definer set search_path='' as $$
declare v_setup bigint;
begin
  perform private.require_settings_confirmation();
  select setup_fee_cents into strict v_setup from public.stores where id=p_store_id for update;
  return public.set_store_fees_with_setup(p_store_id,p_commission_rate_bps,p_monthly_fee_cents,v_setup);
end;
$$;

create function public.set_agreement_max_discount(p_bps integer)
returns text language plpgsql security definer set search_path='' as $$
begin
  perform private.require_settings_confirmation();
  if p_bps is null or p_bps not between 0 and 10000 then raise exception 'invalid discount' using errcode='22023'; end if;
  return private.request_financial_settings('discount',null,jsonb_build_object('agreement_max_discount_bps',p_bps));
end;
$$;

create function public.set_auto_approval(p_enabled boolean,p_max_cents bigint,p_min_paid integer)
returns text language plpgsql security definer set search_path='' as $$
begin
  perform private.require_settings_confirmation();
  if p_enabled is null or p_max_cents is null or p_max_cents not between 0 and 10000000
    or p_min_paid is null or p_min_paid not between 1 and 100 then raise exception 'invalid automatic approval policy' using errcode='23514'; end if;
  return private.request_financial_settings('automatic',null,jsonb_build_object('auto_approve_enabled',p_enabled,
    'auto_approve_max_cents',p_max_cents,'auto_approve_min_paid',p_min_paid));
end;
$$;

create function public.revert_platform_settings(p_event uuid,p_keys text[])
returns text language plpgsql security definer set search_path='' as $$
declare
  v_protected constant text[]:=array['default_addon_rate_bps','default_weekly_rate_bps','default_fortnightly_rate_bps',
    'commission_rate_bps','monthly_fee_cents','setup_fee_cents','trial_days','setup_block_days','late_fee_bps',
    'late_interest_monthly_bps','agreement_max_discount_bps','auto_approve_max_cents','auto_approve_min_paid'];
  v_diff jsonb;
  v_before jsonb;
  v_after jsonb;
  v_expected jsonb;
begin
  perform private.require_settings_confirmation();
  if not coalesce(p_keys && v_protected,false) then
    perform private.revert_platform_settings(p_event,p_keys);
    return 'approved';
  end if;
  if cardinality(p_keys)>20 or array_position(p_keys,null) is not null then
    raise exception 'invalid setting selection' using errcode='22023';
  end if;
  select details into strict v_diff from public.security_events where id=p_event and event_type='settings.changed';
  if exists(select 1 from unnest(p_keys) k(key) where not ((v_diff->k.key) ?& array['de','para']) or v_diff->k.key is null) then
    raise exception 'invalid setting history' using errcode='22023';
  end if;
  select jsonb_object_agg(k.key,v_diff->k.key->'de'),jsonb_object_agg(k.key,v_diff->k.key->'para')
    into v_after,v_expected from unnest(p_keys) k(key);
  v_before:=private.settings_values_for_review(null,v_after);
  if v_before is distinct from v_expected then raise exception 'setting changed again' using errcode='55000'; end if;
  return private.request_financial_settings('revert',null,v_after,p_event);
end;
$$;

create function public.pending_financial_setting_approvals(p_page integer default 0)
returns table(id uuid,action text,store_name text,requested_at timestamptz,requested_by_me boolean,review_details jsonb)
language sql stable security definer set search_path='' as $$
  select q.id,q.action,s.name,q.requested_at,q.requested_by=(select auth.uid()),q.review_details
  from private.dual_approvals q left join public.stores s on s.id=q.store_id
  where (select private.operator_can('admin')) and q.action like 'setting:%' and q.approved_at is null and q.invalidated_at is null
  order by q.requested_at,q.id limit 41 offset least(greatest(coalesce(p_page,0),0),100000)*40;
$$;

create function public.approve_financial_settings(p_id uuid)
returns text language plpgsql security definer set search_path='' as $$
declare
  v_request private.dual_approvals;
  v_actor uuid:=(select auth.uid());
  v_after jsonb;
  v_snapshot jsonb;
  v_result text;
begin
  perform private.require_settings_confirmation();
  select * into v_request from private.dual_approvals q where q.id=p_id and q.action like 'setting:%'
    and q.approved_at is null and q.invalidated_at is null;
  if not found then return 'changed'; end if;
  if v_request.requested_by=v_actor then return 'own_request'; end if;
  v_after:=v_request.review_details->'after';
  v_snapshot:=v_request.review_details||jsonb_build_object('before',private.settings_values_for_review(v_request.store_id,v_after));
  if not exists(select 1 from public.user_memberships m where m.active and m.role='operator' and m.operator_role='admin'
    and m.user_id=v_request.requested_by) then
    update private.dual_approvals set invalidated_at=now() where id=v_request.id and approved_at is null;
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v_request.store_id,v_actor,'finance.dual_approval_invalidated',jsonb_build_object('request_id',v_request.id,'action',v_request.action));
    return 'changed';
  end if;
  v_result:=private.review_dual_approval(v_request.action,v_request.object_id,v_request.store_id,0,v_snapshot,v_request.id);
  if v_result<>'approved' then return v_result; end if;
  case v_request.action
    when 'setting:rates' then perform private.set_default_payment_rates((v_after->>'default_addon_rate_bps')::integer,
      (v_after->>'default_weekly_rate_bps')::integer,(v_after->>'default_fortnightly_rate_bps')::integer);
    when 'setting:tariffs' then perform private.set_platform_fees((v_after->>'commission_rate_bps')::integer,
      (v_after->>'monthly_fee_cents')::bigint,(v_after->>'setup_fee_cents')::bigint,(v_after->>'trial_days')::integer,(v_after->>'setup_block_days')::integer);
    when 'setting:collection' then perform private.set_collection_policy((v_after->>'late_fee_bps')::integer,
      (v_after->>'late_interest_monthly_bps')::integer,(v_after->>'reminder_days_before')::integer,
      array(select jsonb_array_elements_text(v_after->'overdue_reminder_days')::integer));
    when 'setting:unit_tariffs' then perform private.set_store_fees_with_setup(v_request.store_id,(v_after->>'commission_rate_bps')::integer,
      (v_after->>'monthly_fee_cents')::bigint,(v_after->>'setup_fee_cents')::bigint);
    when 'setting:discount' then perform private.set_agreement_max_discount((v_after->>'agreement_max_discount_bps')::integer);
    when 'setting:automatic' then perform private.set_auto_approval((v_after->>'auto_approve_enabled')::boolean,
      (v_after->>'auto_approve_max_cents')::bigint,(v_after->>'auto_approve_min_paid')::integer);
    when 'setting:revert' then perform private.revert_platform_settings((v_request.review_details->>'event_id')::uuid,
      array(select jsonb_object_keys(v_after)));
  end case;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_request.store_id,v_actor,'finance.setting_change_applied',v_request.review_details||
    jsonb_build_object('request_id',v_request.id,'action',v_request.action,'requested_by',v_request.requested_by));
  return 'approved';
end;
$$;

revoke all on function private.require_settings_confirmation(),private.settings_values_for_review(uuid,jsonb),
  private.request_financial_settings(text,uuid,jsonb,uuid) from public,anon,authenticated,service_role;
revoke all on function public.set_default_payment_rates(integer,integer,integer),public.set_default_addon_rate(integer),
  public.set_platform_fees(integer,bigint,bigint,integer,integer),public.set_collection_policy(integer,integer,integer,integer[]),
  public.set_store_fees_with_setup(uuid,integer,bigint,bigint),public.set_store_fees(uuid,integer,bigint),
  public.set_agreement_max_discount(integer),public.set_auto_approval(boolean,bigint,integer),public.revert_platform_settings(uuid,text[]),
  public.pending_financial_setting_approvals(integer),public.approve_financial_settings(uuid) from public,anon,authenticated,service_role;
grant execute on function public.set_default_payment_rates(integer,integer,integer),public.set_default_addon_rate(integer),
  public.set_platform_fees(integer,bigint,bigint,integer,integer),public.set_collection_policy(integer,integer,integer,integer[]),
  public.set_store_fees_with_setup(uuid,integer,bigint,bigint),public.set_store_fees(uuid,integer,bigint),
  public.set_agreement_max_discount(integer),public.set_auto_approval(boolean,bigint,integer),public.revert_platform_settings(uuid,text[]),
  public.pending_financial_setting_approvals(integer),public.approve_financial_settings(uuid) to authenticated;
notify pgrst,'reload schema';
