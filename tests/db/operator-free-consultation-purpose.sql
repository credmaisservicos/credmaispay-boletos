select set_config('qa.operator_purpose.user', gen_random_uuid()::text, true);
insert into auth.users(id, email)
values (current_setting('qa.operator_purpose.user')::uuid, current_setting('qa.operator_purpose.user') || '@example.invalid');
insert into public.user_memberships(user_id, role, operator_role)
values (current_setting('qa.operator_purpose.user')::uuid, 'operator', 'analyst');

select set_config('request.jwt.claims', jsonb_build_object(
  'role', 'authenticated',
  'sub', current_setting('qa.operator_purpose.user'),
  'aal', 'aal2'
)::text, true);

do $$
declare rejected boolean := false;
begin
  begin
    perform public.start_operator_free_consultation(
      p_request_nonce => gen_random_uuid(),
      p_document => '52998224725',
      p_items => array['cpf_receita'],
      p_cep => null,
      p_purpose => 'Arbitrary purpose',
      p_consent => true,
      p_fresh => true
    );
  exception when invalid_parameter_value then
    rejected := sqlerrm = 'finalidade_invalida';
  end;

  if not rejected then raise exception 'core operator consultation did not reject an arbitrary purpose as invalid'; end if;
end $$;
