-- Every supported non-optics niche accepts an operator invite with the standard fee policy.
do $$
declare
  v_operator uuid := gen_random_uuid();
  v_segment text;
  v_invite uuid;
  v_token text;
begin
  insert into auth.users(id, email) values (v_operator, v_operator || '@example.invalid');
  insert into public.user_memberships(user_id, role, operator_role) values (v_operator, 'operator', 'admin');
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
    values (gen_random_uuid(),v_operator,'verified','totp',now(),now());
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_operator,'role','authenticated','aal','aal2')::text,true);
  set local role authenticated;

  foreach v_segment in array array['moveis','colchoes','eletro','celulares','informatica','roupas','calcados','joias','cosmeticos',
    'materiais_construcao','motos_bicicletas','auto_pecas','oficina','pneus','esportes','instrumentos','pet','saude','beleza','educacao','servicos'] loop
    v_token := replace(gen_random_uuid()::text,'-','');
    v_invite := public.create_targeted_store_signup_invite(
      encode(extensions.digest(v_token,'sha256'),'hex'),v_segment,7,null,v_segment,null,null,null,null,null);
    if not exists(select 1 from public.store_signup_invites where id=v_invite and segment=v_segment
      and segment_other is null and commission_rate_bps is null and monthly_fee_cents is null and setup_fee_cents is null) then
      raise exception 'invite or default fee policy was incorrect for %',v_segment;
    end if;
  end loop;
end $$;
