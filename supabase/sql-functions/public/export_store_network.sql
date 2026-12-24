CREATE OR REPLACE FUNCTION public.export_store_network(p_from date, p_to date, p_store uuid, p_format text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_units uuid[]:=private.network_report_units(p_from,p_to,p_store);
  v_root uuid:=(select private.network_root_id());
  v_from timestamptz:=p_from::timestamp at time zone 'America/Sao_Paulo';
  v_to timestamptz:=(p_to+1)::timestamp at time zone 'America/Sao_Paulo';
  v_rows jsonb;
begin
  if p_format='csv' then
    v_rows:=public.store_network_comparison(p_from,p_to,p_store);
  elsif p_format='ofx' then
    if extract(year from (v_to-interval '1 second') at time zone 'UTC')>9999 then
      raise exception 'invalid OFX report period' using errcode='22023';
    end if;
    select coalesce(jsonb_agg(to_jsonb(credit) order by credit.completed_at,credit.id),'[]'::jsonb) into v_rows
    from (
      select p.id,p.store_id,s.name as store_name,p.source,p.completed_at,p.amount_cents::text as amount_cents
      from public.store_payouts p join public.stores s on s.id=p.store_id
      where p.store_id=any(v_units) and p.status='completed' and p.completed_at>=v_from and p.completed_at<v_to
      order by p.completed_at,p.id limit 5001
    ) credit;
    if jsonb_array_length(v_rows)>5000 then raise exception 'network ofx row limit exceeded' using errcode='54000'; end if;
  else raise exception 'invalid report format' using errcode='22023';
  end if;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_root,(select auth.uid()),'data.exported',jsonb_build_object('scope','unidades/rede','format',p_format,
    'from',p_from,'to',p_to,'unit_id',p_store,'row_count',jsonb_array_length(v_rows)));
  return jsonb_build_object('account_id',coalesce(p_store,v_root),'network',p_store is null,'rows',v_rows,
    'starts_at',to_char(v_from at time zone 'UTC','YYYYMMDDHH24MISS'),
    'ends_at',to_char((v_to-interval '1 second') at time zone 'UTC','YYYYMMDDHH24MISS'));
end;
$$;
