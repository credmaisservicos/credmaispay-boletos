CREATE OR REPLACE FUNCTION public.operator_store_onboarding_status(p_store_id uuid) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object(
    'mfa_verified',exists(
      select 1 from auth.users u join public.user_memberships m on m.user_id=u.id and m.active
      join auth.mfa_factors factor on factor.user_id=u.id and factor.status='verified'
      where m.role in ('store_admin','store_staff')
        and nullif(lower(btrim(u.email)),'')=nullif(lower(btrim(s.responsible_email)),'') and (
        (m.role='store_admin' and m.store_id=s.id)
        or exists(select 1 from public.store_branch_access b where b.user_id=u.id and b.store_id=s.id and b.role='store_admin')
        or (m.role='store_admin' and m.store_id=s.parent_store_id and exists(
          select 1 from private.store_network_admins n join public.stores parent on parent.id=n.store_id and parent.active
          where n.store_id=s.parent_store_id and n.user_id=u.id
        ))
      )
    ),
    'payout_verified',private.store_payout_identity_verified(s.id),
    'credentialed_at',progress.credentialed_at,'first_application_at',progress.first_application_at,'first_sale_at',progress.first_sale_at,
    'idle',s.active and progress.first_sale_at is null and coalesce(progress.last_progress_at<=now()-interval '7 days',false)
  )
  from public.stores s cross join lateral private.store_onboarding_progress(s.id) progress
  where s.id=p_store_id and (select private.is_operator());
$$;
