CREATE OR REPLACE FUNCTION public.ai_review_identity(p_application_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
      'full_name', c.full_name,
      'cpf', c.cpf,
      'birth_date', c.birth_date,
      'address', jsonb_build_object(
        'postal_code', c.postal_code, 'street', c.address_line, 'number', c.address_number,
        'complement', c.address_complement, 'neighborhood', c.neighborhood, 'city', c.city, 'state', c.state),
      'occupation', c.occupation,
      'monthly_income_cents', c.monthly_income_cents)
    from public.applications a
    join public.customers c on c.id = a.customer_id
    where a.id = p_application_id
  );
end;
$$;
