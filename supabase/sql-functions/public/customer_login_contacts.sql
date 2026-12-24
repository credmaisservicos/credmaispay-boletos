CREATE OR REPLACE FUNCTION public.customer_login_contacts(p_cpf text) RETURNS TABLE(name text, phone text, email text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select distinct on(c.phone,private.usable_customer_email(c.email)) c.full_name,c.phone,private.usable_customer_email(c.email)
  from public.customers c
  where c.cpf=regexp_replace(coalesce(p_cpf,''),'\D','','g')
    and exists(select 1 from public.applications a join public.sales s on s.application_id=a.id where a.customer_id=c.id)
  order by c.phone,private.usable_customer_email(c.email),c.id
$$;
