-- Public company data for the Terms and Privacy pages (no login): only what is printed on the carnet.
create function public.public_legal_info()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('legal_name', nullif(beneficiary_legal_name, ''), 'cnpj', nullif(beneficiary_cnpj, ''), 'phone', nullif(support_phone, ''), 'email', nullif(support_email, ''))
  from public.platform_settings where singleton
$$;
revoke all on function public.public_legal_info() from public;
grant execute on function public.public_legal_info() to anon, authenticated;
