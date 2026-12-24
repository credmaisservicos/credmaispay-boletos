CREATE OR REPLACE FUNCTION public.notify_expiring_preapprovals() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_count integer;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  with due as (
    update public.cpf_preapprovals p set reminded_at = now()
    where p.revoked_at is null and p.reminded_at is null
      and p.valid_until between (now() at time zone 'America/Sao_Paulo')::date and (now() at time zone 'America/Sao_Paulo')::date + 7
    returning p.cpf, p.amount_cents, p.valid_until
  ), target as (
    select d.*, (select a.store_id from public.applications a join public.customers c on c.id = a.customer_id
                 where c.cpf = d.cpf order by a.created_at desc limit 1) store_id
    from due d
  ), inserted as (
    insert into public.user_notifications (user_id, store_id, event_type, href, details)
    select p.user_id, t.store_id, 'preapproval.expiring', '/loja/recompra',
           jsonb_build_object('amount_cents', t.amount_cents, 'valid_until', t.valid_until)
    from target t cross join lateral private.unit_people(t.store_id, array['store_admin', 'store_staff']) p
    where t.store_id is not null
    returning 1
  ) select count(*) into v_count from inserted;
  return v_count;
end$$;
