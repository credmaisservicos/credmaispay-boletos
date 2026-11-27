-- An audited download by the new auditor is still an operator event in the store's view.
create or replace function public.application_document_access(p_application_id uuid)
returns table (accessed_at timestamptz,document_type text,actor text,actor_kind text)
language plpgsql stable security definer set search_path='' as $$
declare v_operator boolean:=(select private.operator_can_read_credit_documents());
begin
  if not exists(select 1 from public.applications a where a.id=p_application_id and
    (v_operator or (a.store_id=(select private.current_store_id()) and (select private.store_can('documentos_ler'))
      and (select private.can_see_application(a.id))))) then raise exception 'document access denied' using errcode='42501'; end if;
  return query select e.created_at,e.details->>'document_type',
    case when m.role in ('operator','operator_function') and not v_operator then 'CredMaisPay' else coalesce(u.email::text,'Usuário removido') end,
    case when m.role in ('operator','operator_function') then 'operator' else 'store' end
  from public.audit_events e left join auth.users u on u.id=e.actor_id
  left join public.user_memberships m on m.user_id=e.actor_id
  where e.application_id=p_application_id and e.event_type='document.accessed'
  order by e.created_at desc limit 200;
end $$;

-- Contacts recorded by scoped operators retain their author after a function change or deactivation.
create or replace function public.operator_collection_productivity(p_from date,p_to date)
returns table (user_id uuid,display_name text,active boolean,contacts bigint,promises bigint,recovered_installments bigint,recovered_cents bigint)
language plpgsql stable security definer set search_path='' as $$
declare v_from timestamptz; v_until timestamptz;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode='42501'; end if;
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) or p_to<p_from or p_to-p_from>=90
    or p_to>(now() at time zone 'America/Sao_Paulo')::date then raise exception 'invalid reporting period' using errcode='22023'; end if;
  v_from:=p_from::timestamp at time zone 'America/Sao_Paulo';
  v_until:=least((p_to+1)::timestamp at time zone 'America/Sao_Paulo',now());
  return query with contact_counts as (
    select c.created_by,count(*) as contacts,count(*) filter (where c.outcome='promised') as promises
    from public.collection_contacts c where c.created_by is not null and c.created_at>=v_from and c.created_at<v_until group by c.created_by
  ), receipts as (
    select promise.created_by,count(*) as recovered_installments,sum(i.paid_amount_cents)::bigint as recovered_cents
    from public.installments i join public.sales s on s.id=i.sale_id and s.store_id=i.store_id and s.status in ('active','paid')
    cross join lateral (
      select c.created_by from public.collection_contacts c
      where c.installment_id=i.id and c.sale_id=i.sale_id and c.store_id=i.store_id and c.outcome='promised'
        and c.promise_status<>'cancelled' and c.created_at>=i.paid_at-interval '7 days' and c.created_at<i.paid_at
      order by c.created_at desc,c.id desc limit 1
    ) promise
    where i.status='paid' and i.paid_amount_cents>0 and i.agreement_id is null
      and i.paid_at>=v_from and i.paid_at<v_until and i.due_on<(i.paid_at at time zone 'America/Sao_Paulo')::date
    group by promise.created_by
  )
  select m.user_id,coalesce(nullif(trim(m.display_name),''),u.email,'Operador'),m.active,
    coalesce(c.contacts,0),coalesce(c.promises,0),coalesce(r.recovered_installments,0),coalesce(r.recovered_cents,0)
  from public.user_memberships m join auth.users u on u.id=m.user_id
  left join contact_counts c on c.created_by=m.user_id left join receipts r on r.created_by=m.user_id
  where m.role in ('operator','operator_function') and (c.created_by is not null or r.created_by is not null)
  order by coalesce(r.recovered_cents,0) desc,coalesce(c.contacts,0) desc,m.user_id;
end $$;

notify pgrst,'reload schema';
