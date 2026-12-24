CREATE OR REPLACE FUNCTION public.claim_customer_notices(p_limit integer DEFAULT 100) RETURNS TABLE(id uuid, cpf text, kind text, details jsonb, push boolean, first_name text, whatsapp_phone text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.customer_notice_deliveries d set status = 'unknown', completed_at = now(), last_error = 'claim_timeout'
  where d.status = 'sending' and d.claimed_at < now() - interval '1 hour';

  insert into public.customer_notice_deliveries (notice_id, channel)
  select n.id, 'push' from public.customer_notices n
  where n.delivered_at is null and n.created_at > now() - interval '2 days'
    and exists (select 1 from public.push_subscriptions p where p.area = 'customer' and p.customer_cpf = n.cpf)
    and not exists (select 1 from public.contact_optouts o where o.cpf = n.cpf and o.channel = 'all')
  union all
  select n.id, 'whatsapp' from public.customer_notices n
  where n.delivered_at is null and n.kind = 'preapproval' and n.created_at > now() - interval '2 days'
    and exists (select 1 from public.customers c where c.cpf = n.cpf and nullif(trim(c.phone), '') is not null)
    and not exists (select 1 from public.contact_optouts o where o.cpf = n.cpf and o.channel in ('whatsapp', 'all'))
  on conflict do nothing;

  return query
    with picked as (
      select d.notice_id, d.channel from public.customer_notice_deliveries d
      join public.customer_notices n on n.id = d.notice_id
      where n.created_at > now() - interval '2 days'
        and ((d.channel = 'push'
              and exists (select 1 from public.push_subscriptions p where p.area = 'customer' and p.customer_cpf = n.cpf)
              and not exists (select 1 from public.contact_optouts o where o.cpf = n.cpf and o.channel = 'all'))
          or (d.channel = 'whatsapp' and n.kind = 'preapproval'
              and exists (select 1 from public.customers cu where cu.cpf = n.cpf and nullif(trim(cu.phone), '') is not null)
              and not exists (select 1 from public.contact_optouts o where o.cpf = n.cpf and o.channel in ('whatsapp', 'all'))))
        and (d.status = 'pending' or (d.status = 'retry' and d.next_attempt_at <= now() and d.attempt_count < 3))
      order by n.created_at, d.notice_id, d.channel
      limit greatest(1, least(coalesce(p_limit, 100), 500)) for update of d skip locked
    ), claimed as (
      update public.customer_notice_deliveries d set status = 'sending', attempt_count = d.attempt_count + 1,
        claimed_at = now(), completed_at = null, next_attempt_at = null, last_error = null
      from picked p where d.notice_id = p.notice_id and d.channel = p.channel
      returning d.notice_id, d.channel
    ), grouped as (
      select c.notice_id, bool_or(c.channel = 'push') as push, bool_or(c.channel = 'whatsapp') as whatsapp
      from claimed c group by c.notice_id
    )
    select n.id, n.cpf, n.kind, n.details, g.push,
      (select split_part(trim(cu.full_name), ' ', 1) from public.customers cu where cu.cpf = n.cpf order by cu.updated_at desc limit 1),
      case when g.whatsapp then
        (select cu.phone from public.customers cu where cu.cpf = n.cpf order by cu.updated_at desc limit 1)
      end
    from grouped g join public.customer_notices n on n.id = g.notice_id;
end; $$;
