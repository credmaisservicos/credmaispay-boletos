CREATE OR REPLACE FUNCTION public.set_beneficiary_contact(p_legal_name text, p_cnpj text, p_phone text, p_email text, p_address text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_cnpj text := upper(regexp_replace(coalesce(p_cnpj, ''), '[^0-9A-Za-z]', '', 'g'));
  v_email text := lower(trim(coalesce(p_email, '')));
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if v_cnpj <> '' and not private.valid_cnpj(v_cnpj) then raise exception 'invalid cnpj' using errcode = '22023'; end if;
  if v_email <> '' and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'invalid email' using errcode = '22023'; end if;
  update public.platform_settings
  set beneficiary_legal_name = left(trim(coalesce(p_legal_name, '')), 180),
      beneficiary_cnpj = v_cnpj,
      support_phone = left(trim(coalesce(p_phone, '')), 30),
      support_email = v_email,
      beneficiary_address = left(trim(coalesce(p_address, '')), 300),
      updated_by = (select auth.uid()), updated_at = now()
  where singleton;
end;
$_$;
