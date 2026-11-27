create or replace function public.public_store_page(p_slug text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name',s.name,'city',s.city,'state',s.state,'segment',s.segment,
    'whatsapp',coalesce(nullif(s.whatsapp,''),s.phone),'logo_path',s.logo_path,
    'max_installments',private.store_max_installments(s.id))
  from public.stores s where s.slug=lower(p_slug) and s.active;
$$;

create or replace function public.public_simulation_rates()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('monthly_bps',default_addon_rate_bps,'weekly_bps',default_weekly_rate_bps,
    'fortnightly_bps',default_fortnightly_rate_bps,'max_installments',max_installments)
  from public.platform_settings where singleton;
$$;
