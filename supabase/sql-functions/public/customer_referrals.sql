CREATE OR REPLACE FUNCTION public.customer_referrals(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_cpf text := private.customer_session_cpf(p_token);
  v_settings public.platform_settings;
  v_code text;
begin
  if v_cpf is null then return null; end if;
  select * into v_settings from public.platform_settings where singleton;
  if not coalesce(v_settings.referral_enabled, false) then return jsonb_build_object('enabled', false); end if;
  select code into v_code from public.customer_referral_codes where cpf = v_cpf;
  while v_code is null loop
    begin
      insert into public.customer_referral_codes (cpf, code)
      values (v_cpf, (select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + (get_byte(b, i) % 32), 1), '' order by i)
        from (select extensions.gen_random_bytes(8) as b) r, generate_series(0, 7) i))
      returning code into v_code;
    exception when unique_violation then
      select code into v_code from public.customer_referral_codes where cpf = v_cpf;
    end;
  end loop;
  return jsonb_build_object(
    'enabled', true,
    'benefit', v_settings.referral_benefit_text,
    'code', v_code,
    'default_slug', (select st.slug from public.sales s join public.applications a on a.id = s.application_id
      join public.customers c on c.id = a.customer_id join public.stores st on st.id = s.store_id
      where c.cpf = v_cpf and st.active order by s.created_at desc limit 1),
    'referrals', coalesce((select jsonb_agg(jsonb_build_object('first_name', split_part(trim(p.full_name), ' ', 1), 'store', st.name,
        'status', r.status, 'created_at', r.created_at) order by r.created_at desc)
      from (select * from public.referrals where referrer_cpf = v_cpf order by created_at desc limit 100) r
      join public.pre_applications p on p.id = r.pre_application_id join public.stores st on st.id = r.store_id), '[]'::jsonb));
end; $$;
