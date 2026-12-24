CREATE OR REPLACE FUNCTION public.close_monthly_closing(p_month date, p_confirmed boolean) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_closing jsonb;
  v_stores jsonb;
  v_snapshot jsonb;
  v_row public.operator_monthly_closings;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance access required' using errcode = '42501'; end if;
  if p_confirmed is not true then raise exception 'explicit confirmation required' using errcode = '22023'; end if;
  if p_month is null or p_month <> v_month or v_month > (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'invalid closing period' using errcode = '22023';
  end if;

  v_closing := public.monthly_closing(v_month);
  select coalesce(jsonb_agg(to_jsonb(x) order by x.result_cents desc), '[]'::jsonb) into v_stores
  from public.monthly_closing_by_store(v_month) x;
  v_snapshot := jsonb_build_object('closing', v_closing, 'stores', v_stores);

  select * into v_row from public.operator_monthly_closings where period = v_month for update;
  if not found then
    insert into public.operator_monthly_closings(period,status,snapshot,closed_at,closed_by)
    values(v_month,'closed',v_snapshot,now(),(select auth.uid()))
    on conflict (period) do nothing returning * into v_row;
    if found then
      insert into public.audit_events(actor_id,event_type,details)
      values((select auth.uid()),'closing.closed',jsonb_build_object('period',v_month,'snapshot',v_snapshot));
    else
      select * into v_row from public.operator_monthly_closings where period = v_month for update;
    end if;
  elsif v_row.status = 'open' then
    update public.operator_monthly_closings set status='closed',snapshot=v_snapshot,closed_at=now(),closed_by=(select auth.uid()),
      reopened_at=null,reopened_by=null,reopen_reason=null,updated_at=now()
    where period=v_month returning * into v_row;
    insert into public.audit_events(actor_id,event_type,details)
    values((select auth.uid()),'closing.closed',jsonb_build_object('period',v_month,'snapshot',v_snapshot,'reclosed',true));
  end if;
  return jsonb_build_object('period',v_row.period,'status',v_row.status,'snapshot',v_row.snapshot,'closed_at',v_row.closed_at);
end;
$$;
