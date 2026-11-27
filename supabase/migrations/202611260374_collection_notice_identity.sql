-- Disclose a creditor only when publication clearance and its immutable identity agree with current settings.
create function public.collection_notice_identity()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.platform_settings; v_creditor_name text; v_creditor_cnpj text;
begin
  if (select auth.role()) is distinct from 'service_role' and not (select private.operator_can('finance')) then
    raise exception 'access denied' using errcode = '42501';
  end if;
  select * into s from public.platform_settings where singleton;
  select identity.creditor_name, c.creditor_cnpj into v_creditor_name, v_creditor_cnpj
  from (
    select p.id from public.store_terms_publications p
    where p.published_at is not null and p.withdrawn_at is null
      and p.effective_on <= (now() at time zone 'America/Sao_Paulo')::date
    order by p.effective_on desc, p.published_at desc, p.id limit 1
  ) p
  join private.store_terms_release_clearances c on c.publication_id = p.id
  join private.store_access_terms_identity identity on identity.publication_id = p.id
  where identity.creditor_name = btrim(s.beneficiary_legal_name)
    and c.creditor_cnpj = upper(regexp_replace(s.beneficiary_cnpj, '[^0-9A-Za-z]', '', 'g'));
  return jsonb_build_object(
    'creditor', v_creditor_name, 'cnpj', v_creditor_cnpj,
    'support_phone', case when regexp_replace(s.support_phone, '[^0-9]', '', 'g') ~ '^[0-9]{10,13}$' then btrim(s.support_phone) end,
    'support_email', case when btrim(s.support_email) ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then btrim(s.support_email) end
  );
end;
$$;
revoke all on function public.collection_notice_identity() from public, anon;
grant execute on function public.collection_notice_identity() to authenticated, service_role;

notify pgrst, 'reload schema';
