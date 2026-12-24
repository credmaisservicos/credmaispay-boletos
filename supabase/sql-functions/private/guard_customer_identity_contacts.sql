CREATE OR REPLACE FUNCTION private.guard_customer_identity_contacts() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v public.customer_verified_contacts;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.cpf,0));
  if tg_op='UPDATE' then
    if new.cpf is distinct from old.cpf then raise exception 'CPF is immutable' using errcode='22023'; end if;
    if regexp_replace(new.phone,'\D','','g') is not distinct from regexp_replace(old.phone,'\D','','g') and (
      nullif(lower(trim(new.email)),'') is not distinct from nullif(lower(trim(old.email)),'')
      or (new.email is null and private.is_legacy_customer_import_email(old.cpf,old.email))) then return new; end if;
    if ((select private.operator_can('admin')) or (select auth.role())='service_role') and new.full_name='Titular anonimizado' and new.phone='' and new.email='' then return new; end if;
    if not private.crm_contact_locked(new.cpf) then return new; end if;
    select * into v from public.customer_verified_contacts where cpf=new.cpf;
    if (regexp_replace(new.phone,'\D','','g') is distinct from regexp_replace(old.phone,'\D','','g') and (v.phone is null or regexp_replace(new.phone,'\D','','g') is distinct from v.phone))
      or (lower(trim(new.email)) is distinct from lower(trim(old.email)) and (v.email is null or lower(trim(new.email)) is distinct from v.email)) then
      raise exception 'verified contact required' using errcode='55001';
    end if;
  elsif private.crm_contact_locked(new.cpf) and not exists(select 1 from public.customers c where c.cpf=new.cpf
    and regexp_replace(c.phone,'\D','','g')=regexp_replace(new.phone,'\D','','g')
    and lower(trim(c.email)) is not distinct from lower(trim(new.email))) then
    raise exception 'verified contact required' using errcode='55001';
  end if;
  return new;
end;
$$;
