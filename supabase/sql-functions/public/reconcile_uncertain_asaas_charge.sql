CREATE OR REPLACE FUNCTION public.reconcile_uncertain_asaas_charge(p_operation uuid, p_creator uuid, p_environment text, p_remote_id text, p_actor uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_op public.asaas_operations;
  v_first timestamptz;
  v_event text;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode='42501';
  end if;
  if p_actor is not null and not exists(select 1 from public.user_memberships m
    where m.user_id=p_actor and m.active and m.role='operator' and m.operator_role in ('admin','finance')) then
    raise exception 'finance required' using errcode='42501';
  end if;
  select * into v_op from public.asaas_operations
  where id=p_operation and creator=p_creator and environment=p_environment
    and kind='charge' and state='uncertain' and remote_id is null;
  if not found then return 'changed'; end if;

  -- Keep the sale-first row lock order used by charge creation and cancellation.
  perform 1 from public.sales where id=private.charge_target_sale(v_op.target_reference) for update;
  select * into v_op from public.asaas_operations
  where id=p_operation and creator=p_creator and environment=p_environment
    and kind='charge' and state='uncertain' and remote_id is null for update;
  if not found then return 'changed'; end if;

  if p_remote_id is not null then
    if p_remote_id !~ '^pay_[A-Za-z0-9_-]{1,100}$' or v_op.customer_id is null then
      raise exception 'invalid verified charge' using errcode='22023';
    end if;
    update public.asaas_operations set state='created',remote_id=p_remote_id,updated_at=now() where id=v_op.id;
    perform public.remember_asaas_charge(v_op.id);
    v_event := 'asaas.charge_linked';
  else
    if v_op.updated_at>now()-interval '2 hours' then return 'waiting'; end if;
    if v_op.result->>'recovery_creator'=v_op.creator::text then
      v_first := (v_op.result->>'recovery_first_empty_at')::timestamptz;
    end if;
    if v_first is null then
      update public.asaas_operations set result=result || jsonb_build_object(
        'recovery_creator',v_op.creator,'recovery_first_empty_at',now()) where id=v_op.id;
      return 'checked';
    end if;
    if v_first>now()-interval '30 minutes' then return 'waiting'; end if;
    update public.asaas_operations set state='rejected',updated_at=now(),
      result=result || jsonb_build_object('recovery_second_empty_at',now(),'recovery_reason','confirmed_no_charge')
    where id=v_op.id;
    v_event := 'asaas.charge_missing_confirmed';
  end if;

  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_op.store_id,p_actor,v_event,jsonb_build_object(
    'operation_id',v_op.id,'environment',v_op.environment,'target_reference',v_op.target_reference,
    'first_empty_at',v_first,'remote_id',p_remote_id));
  return case when p_remote_id is null then 'rejected' else 'linked' end;
end;
$_$;
