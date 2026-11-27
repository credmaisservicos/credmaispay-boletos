-- Recheck the validity presented by the form under the row lock, including on retry.
create function public.operator_change_preapproval_batch(p_ids uuid[],p_validities date[],p_operation text)
returns integer language plpgsql security definer set search_path='' as $$
declare
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_offer public.cpf_preapprovals;
  v_validity date;
  v_changed integer:=0;
begin
  if not (select private.operator_can('credit')) then
    raise exception 'operator access required' using errcode='42501';
  end if;
  if p_operation is null or p_operation not in ('extend','revoke')
    or coalesce(cardinality(p_ids),0) not between 1 and 100
    or cardinality(p_validities) is distinct from cardinality(p_ids)
    or array_ndims(p_ids)<>1 or array_ndims(p_validities)<>1
    or array_position(p_validities,null) is not null
    or (select count(distinct id) from unnest(p_ids) as ids(id))<>cardinality(p_ids) then
    raise exception 'invalid preapproval selection' using errcode='22023';
  end if;

  for v_offer in
    select offer.* from public.cpf_preapprovals offer
    join unnest(p_ids,p_validities) as selected(id,valid_until) using(id,valid_until)
    where offer.revoked_at is null
    order by offer.id for update of offer
  loop
    if p_operation='revoke' then
      perform public.revoke_cpf_preapproval(v_offer.id);
    else
      v_validity:=greatest(v_offer.valid_until,v_today)+30;
      perform public.update_preapproval(v_offer.id,v_offer.amount_cents,v_offer.max_installments,v_validity);
      insert into public.audit_events(store_id,actor_id,event_type,details)
      values(null,(select auth.uid()),'preapproval.extended',jsonb_build_object(
        'preapproval_id',v_offer.id,'previous_valid_until',v_offer.valid_until,'valid_until',v_validity));
    end if;
    v_changed:=v_changed+1;
  end loop;
  return v_changed;
end;
$$;

revoke all on function public.operator_change_preapproval_batch(uuid[],date[],text) from public,anon,authenticated,service_role;
grant execute on function public.operator_change_preapproval_batch(uuid[],date[],text) to authenticated;
notify pgrst,'reload schema';
