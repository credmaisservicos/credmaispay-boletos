CREATE OR REPLACE FUNCTION private.store_onboarding_progress(p_store_id uuid) RETURNS TABLE(credentialed_at timestamp with time zone, first_application_at timestamp with time zone, first_sale_at timestamp with time zone, last_progress_at timestamp with time zone)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select progress.credentialed_at,submissions.first_at,sales.first_at,
    case when progress.credentialed_at is not null then greatest(progress.credentialed_at,submissions.last_at) end
  from public.stores s
  left join public.store_terms_pilot pilot on pilot.store_id=s.id and pilot.enabled
  left join lateral (
    select min(a.accepted_at) as first_at from public.store_terms_acceptances a where a.store_id=s.id
  ) accepted on true
  left join lateral (
    select min(c.reviewed_at) as first_at from public.store_signup_requests c where c.store_id=s.id and c.status='approved'
  ) registration on true
  left join lateral (
    select min(e.created_at) as first_at from public.audit_events e where e.store_id=s.id and e.event_type='store.created'
  ) creation on true
  cross join lateral (
    select case when pilot.enabled then accepted.first_at else coalesce(accepted.first_at,registration.first_at,creation.first_at) end
      as credentialed_at
  ) progress
  left join lateral (
    select min(a.submitted_at) as first_at,max(a.submitted_at) as last_at
    from public.applications a where a.store_id=s.id and a.submitted_at is not null
  ) submissions on true
  left join lateral (select min(sale.created_at) as first_at from public.sales sale where sale.store_id=s.id) sales on true
  where s.id=p_store_id;
$$;
