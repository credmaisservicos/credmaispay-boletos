CREATE OR REPLACE FUNCTION public.claim_collection_send(p_sale_id uuid, p_channels text[]) RETURNS text[]
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_claimed text[] := '{}';
  v_channel text;
  v_cpf text;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select c.cpf into v_cpf from public.sales s
  join public.applications a on a.id = s.application_id and a.store_id = s.store_id
  join public.customers c on c.id = a.customer_id and c.store_id = a.store_id
  where s.id = p_sale_id and s.status = 'active';
  if v_cpf is null then return v_claimed; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_cpf,0));
  delete from public.collection_send_claims where day < v_today - 7;
  foreach v_channel in array coalesce(p_channels, '{}') loop
    if v_channel in ('whatsapp', 'email') and not private.contact_channel_blocked(v_cpf, v_channel) then
      insert into public.collection_send_claims (sale_id, day, channel) values (p_sale_id, v_today, v_channel) on conflict do nothing;
      if found then v_claimed := v_claimed || v_channel; end if;
    end if;
  end loop;
  return v_claimed;
end;
$$;
