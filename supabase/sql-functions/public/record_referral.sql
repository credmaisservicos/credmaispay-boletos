CREATE OR REPLACE FUNCTION public.record_referral(p_pre_application_id uuid, p_code text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_pre public.pre_applications;
  v_referrer text;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if not coalesce((select referral_enabled from public.platform_settings where singleton), false) then return; end if;
  select cpf into v_referrer from public.customer_referral_codes where code = upper(coalesce(p_code, ''));
  select * into v_pre from public.pre_applications where id = p_pre_application_id;
  if v_referrer is null or v_pre.id is null or v_pre.cpf = v_referrer then return; end if;
  if exists (select 1 from public.sales s join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id where c.cpf = v_pre.cpf) then return; end if;
  insert into public.referrals (code, referrer_cpf, referrer_first_name, store_id, pre_application_id, referred_cpf_hash)
  values (upper(p_code), v_referrer,
    left(split_part(trim(coalesce((select c.full_name from public.customers c where c.cpf = v_referrer order by c.created_at desc limit 1), 'Cliente')), ' ', 1), 60),
    v_pre.store_id, v_pre.id, encode(extensions.digest(v_pre.cpf, 'sha256'), 'hex'))
  on conflict (referred_cpf_hash) where status <> 'cancelada' do nothing;
end; $$;
