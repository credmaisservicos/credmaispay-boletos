CREATE OR REPLACE FUNCTION public.notify_broken_promises() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date; v_row record; v_count integer := 0;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  for v_row in
    select distinct on (c.sale_id) c.id, c.sale_id, c.store_id, c.promised_on, s.application_id
    from public.collection_contacts c join public.sales s on s.id = c.sale_id
    order by c.sale_id, c.created_at desc
  loop
    if v_row.promised_on is not null and v_row.promised_on < v_today
      and not exists (select 1 from public.collection_contacts where id = v_row.id and broken_notified_at is not null)
      and exists (select 1 from public.installments i where i.sale_id = v_row.sale_id and i.status not in ('paid', 'cancelled') and i.due_on < v_today) then
      perform private.notify_operators(v_row.store_id, 'collection.promise_broken', '/operador/solicitacoes/' || v_row.application_id, v_row.application_id, jsonb_build_object('promised_on', v_row.promised_on));
      update public.collection_contacts set broken_notified_at = now() where id = v_row.id;
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end; $$;
