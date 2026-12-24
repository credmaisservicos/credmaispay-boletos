CREATE OR REPLACE FUNCTION private.credit_second_review_target(p_application_id uuid) RETURNS TABLE(decision_id uuid, store_id uuid, first_reviewer_id uuid, threshold_cents bigint, confirmed_at timestamp with time zone)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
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
