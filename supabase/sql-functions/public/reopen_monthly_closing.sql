CREATE OR REPLACE FUNCTION public.reopen_monthly_closing(p_month date, p_reason text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_row public.operator_monthly_closings;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance access required' using errcode = '42501'; end if;
  if p_month is null or p_month <> v_month then raise exception 'invalid closing period' using errcode = '22023'; end if;
  if length(trim(coalesce(p_reason,''))) not between 3 and 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_row from public.operator_monthly_closings where period = v_month for update;
  if not found then raise exception 'closing period not found' using errcode = 'P0002'; end if;
  if v_row.status <> 'closed' then raise exception 'closing period is already open' using errcode = '22023'; end if;
  update public.operator_monthly_closings set status='open',reopened_at=now(),reopened_by=(select auth.uid()),reopen_reason=trim(p_reason),updated_at=now()
    where period=v_month returning * into v_row;
  insert into public.audit_events(actor_id,event_type,details)
  values((select auth.uid()),'closing.reopened',jsonb_build_object('period',v_month,'reason',trim(p_reason),'closed_at',v_row.closed_at,'closed_by',v_row.closed_by));
  return jsonb_build_object('period',v_row.period,'status',v_row.status,'reason',v_row.reopen_reason,'reopened_at',v_row.reopened_at);
end;
$$;
