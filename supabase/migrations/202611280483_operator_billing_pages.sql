create function public.operator_billing_installment_page(
  p_today date, p_store_id uuid, p_day date, p_filter text, p_query text, p_page integer
)
returns jsonb
language plpgsql stable security invoker
set search_path = ''
as $$
declare
  v_query text := nullif(lower(left(p_query, 100)), '');
  v_ascending boolean := p_filter not in ('pagas', 'todas');
begin
  if not (select private.is_operator()) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  if p_today is null or p_filter is null
    or p_filter not in ('abertas', 'vencidas', 'semana', 'sem-boleto', 'pagas', 'todas') then
    raise exception 'invalid installment filters' using errcode = '22023';
  end if;

  return (
    with filtered as not materialized (
      select i.id, i.store_id, i.sale_id, i.installment_number, i.due_on, i.amount_cents,
        i.status, i.boleto_url, i.digitable_line, i.paid_method
      from public.installments i
      where (p_store_id is null or i.store_id = p_store_id)
        and (p_day is null or i.due_on = p_day)
        and case p_filter
          when 'abertas' then i.status not in ('paid', 'cancelled')
          when 'vencidas' then i.status not in ('paid', 'cancelled') and i.due_on < p_today
          when 'semana' then i.status not in ('paid', 'cancelled') and i.due_on between p_today and p_today + 7
          when 'sem-boleto' then i.status = 'scheduled' and i.boleto_url is null
          when 'pagas' then i.status = 'paid'
          else true
        end
        and (v_query is null or exists (
          select 1
          from public.sales s
          left join public.applications a on a.id = s.application_id and a.store_id = s.store_id
          left join public.customers c on c.id = a.customer_id and c.store_id = s.store_id
          left join public.stores st on st.id = s.store_id
          where s.id = i.sale_id and s.store_id = i.store_id
            and (strpos(lower(c.full_name), v_query) > 0 or strpos(lower(a.protocol), v_query) > 0
              or strpos(lower(st.name), v_query) > 0)
        ))
    ), counts as (
      select count(*) as total from filtered
    ), page as (
      select total, least(greatest(1, least(coalesce(p_page, 1), 1000000)), greatest(0, total - 1) / 50 + 1) as number
      from counts
    ), rows as (
      select f.* from filtered f
      order by case when v_ascending then f.due_on end, case when not v_ascending then f.due_on end desc, f.id
      limit 50 offset (((select number from page) - 1) * 50)
    )
    select jsonb_build_object('page', p.number, 'total', p.total, 'rows', coalesce((
      select jsonb_agg(to_jsonb(r) order by case when v_ascending then r.due_on end,
        case when not v_ascending then r.due_on end desc, r.id)
      from rows r
    ), '[]'::jsonb))
    from page p
  );
end;
$$;

create function public.operator_billing_reminder_page(
  p_status text, p_channel text, p_query text, p_page integer
)
returns jsonb
language plpgsql stable security invoker
set search_path = ''
as $$
declare
  v_query text := nullif(lower(left(p_query, 100)), '');
  v_ascending boolean := coalesce(p_status in ('scheduled', 'sending'), false);
begin
  if not (select private.is_operator()) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  if p_status not in ('failed', 'scheduled', 'sending', 'sent') or p_channel not in ('email', 'whatsapp') then
    raise exception 'invalid reminder filters' using errcode = '22023';
  end if;

  return (
    with filtered as not materialized (
      select j.id, j.store_id, j.installment_id, j.agreement_installment_id, j.channel, j.scheduled_on,
        j.status, j.attempts, j.last_error_code, j.provider_message_id, j.sent_at, j.reminder_kind
      from public.notification_jobs j
      where (p_status is null or j.status = p_status) and (p_channel is null or j.channel = p_channel)
        and (v_query is null or exists (
          select 1 from public.stores st where st.id = j.store_id and strpos(lower(st.name), v_query) > 0
        ) or exists (
          select 1
          from public.sales s
          join public.applications a on a.id = s.application_id and a.store_id = s.store_id
          left join public.customers c on c.id = a.customer_id and c.store_id = s.store_id
          where s.store_id = j.store_id and s.id = coalesce(
            (select i.sale_id from public.installments i where i.id = j.installment_id and i.store_id = j.store_id),
            (select g.sale_id from public.agreement_installments ai
             join public.agreements g on g.id = ai.agreement_id and g.store_id = ai.store_id
             where ai.id = j.agreement_installment_id and ai.store_id = j.store_id)
          ) and (strpos(lower(c.full_name), v_query) > 0 or strpos(lower(a.protocol), v_query) > 0)
        ))
    ), counts as (
      select count(*) as total from filtered
    ), page as (
      select total, least(greatest(1, least(coalesce(p_page, 1), 1000000)), greatest(0, total - 1) / 50 + 1) as number
      from counts
    ), rows as (
      select f.* from filtered f
      order by case when v_ascending then f.scheduled_on end, case when not v_ascending then f.scheduled_on end desc, f.id
      limit 50 offset (((select number from page) - 1) * 50)
    )
    select jsonb_build_object('page', p.number, 'total', p.total, 'rows', coalesce((
      select jsonb_agg(to_jsonb(r) order by case when v_ascending then r.scheduled_on end,
        case when not v_ascending then r.scheduled_on end desc, r.id)
      from rows r
    ), '[]'::jsonb))
    from page p
  );
end;
$$;

revoke all on function public.operator_billing_installment_page(date, uuid, date, text, text, integer),
  public.operator_billing_reminder_page(text, text, text, integer) from public, anon, service_role;
grant execute on function public.operator_billing_installment_page(date, uuid, date, text, text, integer),
  public.operator_billing_reminder_page(text, text, text, integer) to authenticated;

notify pgrst, 'reload schema';
