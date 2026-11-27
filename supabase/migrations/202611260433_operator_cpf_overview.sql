create index bureau_consultations_document_recent_idx
  on public.bureau_consultations (document, created_at desc, id desc) where document_type = 'cpf';

create function public.operator_cpf_principal(p_cpf text)
returns bigint language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select private.operator_can('credit')) then
    raise exception 'credit operator required' using errcode = '42501';
  end if;
  if p_cpf is null or p_cpf !~ '^[0-9]{11}$' or not private.valid_cpf(p_cpf) then
    raise exception 'invalid CPF' using errcode = '22023';
  end if;
  return private.open_principal_for_cpf(p_cpf, null);
end;
$$;

revoke all on function public.operator_cpf_principal(text) from public, anon, authenticated, service_role;
grant execute on function public.operator_cpf_principal(text) to authenticated;
