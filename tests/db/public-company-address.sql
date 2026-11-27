update public.platform_settings set beneficiary_legal_name='Credora QA',beneficiary_cnpj='11222333000181',
  beneficiary_address='Rua QA, 10, São Paulo/SP',support_phone='11900001111',support_email='sac@example.invalid' where singleton;
set local role anon;
do $$
declare info jsonb := public.public_legal_info();
begin
  if info is distinct from '{"legal_name":"Credora QA","cnpj":"11222333000181","address":"Rua QA, 10, São Paulo/SP","phone":"11900001111","email":"sac@example.invalid"}'::jsonb then
    raise exception 'public legal info did not return exactly the configured company fields';
  end if;
end $$;
reset role;
