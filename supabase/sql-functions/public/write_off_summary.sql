CREATE OR REPLACE FUNCTION public.write_off_summary(p_from date, p_to date) RETURNS TABLE(written_off_count bigint, written_off_cents bigint, open_cents bigint, recovered_count bigint, recovered_cents bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  select count(*) filter (where (i.written_off_at at time zone 'America/Sao_Paulo')::date between p_from and p_to),
    coalesce(sum(i.amount_cents) filter (where (i.written_off_at at time zone 'America/Sao_Paulo')::date between p_from and p_to), 0)::bigint,
    coalesce(sum(i.amount_cents) filter (where i.status not in ('paid', 'cancelled')), 0)::bigint,
    count(*) filter (where i.status = 'paid' and (i.paid_at at time zone 'America/Sao_Paulo')::date between p_from and p_to),
    coalesce(sum(coalesce(i.paid_amount_cents, i.amount_cents)) filter (where i.status = 'paid' and (i.paid_at at time zone 'America/Sao_Paulo')::date between p_from and p_to), 0)::bigint
  from public.installments i where i.written_off_at is not null;
end $$;
