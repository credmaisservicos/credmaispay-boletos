CREATE OR REPLACE FUNCTION public.cpf_restriction_links() RETURNS TABLE(cpf text, linked_to text, via text, last_application_at timestamp with time zone)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  with restricted as (
    select distinct c.cpf, nullif(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), '') phone,
           nullif(lower(trim(coalesce(c.address_line, '') || ' ' || coalesce(c.postal_code, ''))), '') address
    from public.cpf_restrictions r join public.customers c on c.cpf = r.cpf where r.removed_at is null
  )
  select distinct on (c.cpf) c.cpf, r.cpf,
         case when r.phone is not null and regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') = r.phone then 'telefone' else 'endereço' end,
         (select max(a.created_at) from public.applications a where a.customer_id = c.id)
  from public.customers c join restricted r on c.cpf <> r.cpf and (
    (r.phone is not null and regexp_replace(coalesce(c.phone, ''), '\D', '', 'g') = r.phone)
    or (r.address is not null and lower(trim(coalesce(c.address_line, '') || ' ' || coalesce(c.postal_code, ''))) = r.address))
  where not exists (select 1 from public.cpf_restrictions x where x.cpf = c.cpf and x.removed_at is null)
  order by c.cpf
  limit 50;
end$$;
