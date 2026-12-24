CREATE OR REPLACE FUNCTION private.qualify_referral() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text;
begin
  select c.cpf into v_cpf from public.applications a join public.customers c on c.id = a.customer_id where a.id = new.application_id;
  if v_cpf is null or exists (select 1 from public.sales s join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id where c.cpf = v_cpf and s.id <> new.id) then return new; end if;
  update public.referrals set status = 'qualificada', qualified_at = now(), sale_id = new.id
  where referred_cpf_hash = encode(extensions.digest(v_cpf, 'sha256'), 'hex') and status = 'pendente';
  return new;
end; $$;
