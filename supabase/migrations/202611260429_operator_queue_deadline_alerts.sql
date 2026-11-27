create function private.operator_queue_deadline_counts(p_as_of timestamptz)
returns jsonb language plpgsql stable set search_path='' as $$
declare v_today date:=(p_as_of at time zone 'America/Sao_Paulo')::date;
begin
  return jsonb_build_object(
    'credit',(select count(*) from public.applications a cross join public.platform_settings p
      where p.singleton and a.status='submitted' and coalesce(a.submitted_at,a.created_at)<p_as_of-make_interval(mins=>coalesce(p.response_target_minutes,30))),
    'support',(select count(*) from public.support_tickets t where t.status='open'
      and (t.paused_until is null or t.paused_until<=p_as_of) and private.support_response_due(t.response_waiting_since,t.priority)<p_as_of),
    'collection',(select count(*) from public.sales s
      cross join lateral (select c.outcome,c.promise_status,c.promised_on from public.collection_contacts c
        where c.sale_id=s.id and c.store_id=s.store_id and c.created_at<=p_as_of order by c.created_at desc,c.id desc limit 1) last_contact
      where s.status='active' and last_contact.outcome='callback' and last_contact.promise_status='open' and last_contact.promised_on<v_today
        and exists(select 1 from public.installments i where i.sale_id=s.id and i.store_id=s.store_id and i.status not in ('paid','cancelled')
          and i.agreement_id is null and i.due_on<v_today)
        and not exists(select 1 from public.agreements g where g.sale_id=s.id and g.status='active'))
  );
end $$;
revoke all on function private.operator_queue_deadline_counts(timestamptz) from public,anon,authenticated,service_role;

create function public.operator_queue_deadline_alerts()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode='42501'; end if;
  return private.operator_queue_deadline_counts(now());
end $$;
revoke all on function public.operator_queue_deadline_alerts() from public,anon,authenticated,service_role;
grant execute on function public.operator_queue_deadline_alerts() to authenticated;

notify pgrst,'reload schema';
