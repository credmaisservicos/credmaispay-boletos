-- Reserve one queue item per transaction and record a second review of a specific credit decision.
create function public.claim_next_analysis_application()
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_application_id uuid;
  v_store_id uuid;
  v_user_id uuid := (select auth.uid());
begin
  if not (select private.operator_can('credit')) then
    raise exception 'credit operator required' using errcode = '42501';
  end if;

  select a.id, a.store_id into v_application_id, v_store_id
  from public.applications a
  where a.status = 'submitted'
    and a.archived_at is null and a.discarded_at is null
    and not exists (select 1 from public.application_assignments ass where ass.application_id = a.id)
  order by coalesce(a.operator_priority, false) desc, coalesce(a.customer_waiting, false) desc, a.submitted_at, a.id
  for update of a skip locked
  limit 1;
  if not found then return null; end if;

  insert into public.application_assignments (application_id, store_id, user_id, assigned_by)
  values (v_application_id, v_store_id, v_user_id, v_user_id)
  on conflict (application_id) do nothing;
  if not found then return null; end if;

  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_store_id, v_application_id, v_user_id, 'application.assigned',
    jsonb_build_object('user_id', v_user_id, 'source', 'next_in_queue'));
  return v_application_id;
end;
$$;

alter table public.platform_settings
  add column credit_second_review_threshold_cents bigint not null default 0
  check (credit_second_review_threshold_cents between 0 and 100000000);

create table public.application_second_reviews (
  decision_id uuid primary key references public.application_decisions(id) on delete cascade,
  reviewer_id uuid references auth.users(id) on delete set null,
  threshold_cents bigint not null check (threshold_cents > 0),
  note text not null check (length(note) <= 500),
  created_at timestamptz not null default now()
);
alter table public.application_second_reviews enable row level security;
revoke all on public.application_second_reviews from public, anon, authenticated, service_role;
grant select on public.application_second_reviews to authenticated;
create policy application_second_reviews_credit_read on public.application_second_reviews
  for select to authenticated using ((select private.operator_can('credit')));

create function public.set_credit_second_review_threshold(p_cents bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_previous bigint;
begin
  if not (select private.operator_can('admin')) then
    raise exception 'admin operator required' using errcode = '42501';
  end if;
  if not (select private.recent_mfa(300)) then
    raise exception 'recent mfa required' using errcode = '28000';
  end if;
  if p_cents is null or p_cents not between 0 and 100000000 then
    raise exception 'invalid review threshold' using errcode = '22023';
  end if;
  select credit_second_review_threshold_cents into strict v_previous from public.platform_settings where singleton for update;
  if v_previous = p_cents then return; end if;
  update public.platform_settings
  set credit_second_review_threshold_cents = p_cents, updated_by = (select auth.uid()), updated_at = now()
  where singleton;
  insert into public.security_events (actor_id, event_type, details)
  values ((select auth.uid()), 'settings.changed',
    jsonb_build_object('area', 'credit_second_review_threshold', 'previous_cents', v_previous, 'threshold_cents', p_cents));
end;
$$;

create function private.credit_second_review_target(p_application_id uuid)
returns table (decision_id uuid, store_id uuid, first_reviewer_id uuid, threshold_cents bigint, confirmed_at timestamptz)
language sql stable set search_path = '' as $$
  select d.id, a.store_id, d.operator_id,
    coalesce(r.threshold_cents, s.credit_second_review_threshold_cents), r.created_at
  from public.applications a
  cross join public.platform_settings s
  cross join lateral (
    select ad.id, ad.action, ad.operator_id, ad.approved_sale_amount_cents, ad.approved_entry_cents, ad.valid_until
    from public.application_decisions ad
    where ad.application_id = a.id
    order by ad.created_at desc, ad.id desc limit 1
  ) d
  left join public.application_second_reviews r on r.decision_id = d.id
  where a.id = p_application_id and s.singleton and d.action = 'approved'
    and (r.decision_id is not null or (
      a.archived_at is null and a.discarded_at is null
      and (a.status = 'sale_completed'
        or (a.status = 'approved' and d.valid_until >= (now() at time zone 'America/Sao_Paulo')::date))
      and d.operator_id is not null
      and s.credit_second_review_threshold_cents > 0
      and d.approved_sale_amount_cents - coalesce(d.approved_entry_cents, 0) >= s.credit_second_review_threshold_cents
    ));
$$;
revoke all on function private.credit_second_review_target(uuid) from public, anon, authenticated, service_role;

create function public.credit_second_review_status(p_application_id uuid)
returns table (decision_id uuid, threshold_cents bigint, confirmed_at timestamptz, can_confirm boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select private.operator_can('credit')) then
    raise exception 'credit operator required' using errcode = '42501';
  end if;
  return query
    select r.decision_id, r.threshold_cents, r.confirmed_at,
      r.confirmed_at is null and r.first_reviewer_id <> (select auth.uid())
    from private.credit_second_review_target(p_application_id) r;
end;
$$;

create function public.record_credit_second_review(p_application_id uuid, p_decision_id uuid, p_note text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_review record;
  v_reviewer uuid := (select auth.uid());
  v_note text := trim(coalesce(p_note, ''));
begin
  if not (select private.operator_can('credit')) then
    raise exception 'credit operator required' using errcode = '42501';
  end if;
  if length(v_note) > 500 then raise exception 'note too long' using errcode = '22023'; end if;

  perform 1 from public.applications where id = p_application_id for update;
  select * into v_review from private.credit_second_review_target(p_application_id);
  if not found or v_review.decision_id is distinct from p_decision_id then
    raise exception 'decision no longer eligible for second review' using errcode = '22023';
  end if;
  if v_review.first_reviewer_id is not distinct from v_reviewer then
    raise exception 'first reviewer cannot confirm' using errcode = '42501';
  end if;
  if v_review.confirmed_at is not null then return; end if;

  insert into public.application_second_reviews (decision_id, reviewer_id, threshold_cents, note)
  values (p_decision_id, v_reviewer, v_review.threshold_cents, v_note);
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_review.store_id, p_application_id, v_reviewer, 'application.second_review_confirmed',
    jsonb_build_object('decision_id', p_decision_id, 'first_reviewer_id', v_review.first_reviewer_id,
      'threshold_cents', v_review.threshold_cents));
end;
$$;

revoke all on function public.claim_next_analysis_application(), public.set_credit_second_review_threshold(bigint),
  public.credit_second_review_status(uuid), public.record_credit_second_review(uuid, uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.claim_next_analysis_application(), public.set_credit_second_review_threshold(bigint),
  public.credit_second_review_status(uuid), public.record_credit_second_review(uuid, uuid, text)
  to authenticated;
