create function private.store_payout_identity_verified(p_store_id uuid)
returns boolean language sql stable set search_path='' as $$
  select exists(
    select 1 from public.stores s
    join public.stores holder on holder.id=coalesce(s.parent_store_id,s.id) and holder.active
    cross join lateral (
      select regexp_replace(holder.owner_cpf,'[^0-9]','','g') as cpf,
        upper(regexp_replace(holder.cnpj,'[^0-9A-Za-z]','','g')) as cnpj
    ) identity
    where s.id=p_store_id and s.active and s.payout_method='pix' and holder.payout_method='pix'
      and (s.payout_destination,s.payout_pix_key_type)=(holder.payout_destination,holder.payout_pix_key_type)
      and (
        (holder.person_type='pf' and s.payout_pix_key_type='CPF' and s.payout_destination=identity.cpf
          and private.valid_cpf(identity.cpf))
        or (holder.person_type='pj' and s.payout_pix_key_type='CNPJ' and s.payout_destination=identity.cnpj
          and private.valid_cnpj(identity.cnpj))
      )
  );
$$;

create function private.store_payout_verification_required(p_store_id uuid)
returns boolean language sql stable set search_path='' as $$
  select case when exists(select 1 from public.store_terms_pilot p where p.store_id=p_store_id and p.enabled)
    then not private.store_payout_identity_verified(p_store_id) else false end;
$$;

create function public.store_payout_verification_required()
returns boolean language sql stable security definer set search_path='' as $$
  select private.store_payout_verification_required((select private.current_store_id()));
$$;

create function public.store_onboarding_status()
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object(
    'contrato',case when coalesce(p.enabled,false) then exists(
      select 1 from private.applicable_store_terms_document(s.id,s.parent_store_id is not null) d
      join public.store_terms_acceptances a on a.document_id=d.id and a.store_id=s.id
    ) else coalesce(o.items->'contrato'='true'::jsonb,false) end,
    'documentos',coalesce(o.items->'documentos'='true'::jsonb,false),
    'treinamento',coalesce(o.items->'treinamento'='true'::jsonb,false),
    'material',coalesce(o.items->'material'='true'::jsonb,false),
    'visita',coalesce(o.items->'visita'='true'::jsonb,false),
    'payout_status',case when private.store_payout_identity_verified(s.id) then 'verified'
      when nullif(btrim(s.payout_destination),'') is null then 'missing' else 'unverified' end,
    'payout_required',private.store_payout_verification_required(s.id)
  )
  from public.stores s left join public.store_onboarding o on o.store_id=s.id
  left join public.store_terms_pilot p on p.store_id=s.id
  where s.id=(select private.current_store_id()) and s.active and (select private.is_store_admin());
$$;

create function private.require_verified_store_payout_for_sale()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if private.store_payout_verification_required(new.store_id) then
    raise exception 'verified payout account required' using errcode='P0D02';
  end if;
  return new;
end;
$$;
create trigger require_verified_store_payout_for_sale before insert on public.sales
  for each row execute function private.require_verified_store_payout_for_sale();

revoke all on function private.store_payout_identity_verified(uuid),private.store_payout_verification_required(uuid),
  private.require_verified_store_payout_for_sale(),public.store_payout_verification_required(),public.store_onboarding_status()
  from public,anon,authenticated,service_role;
grant execute on function public.store_payout_verification_required(),public.store_onboarding_status() to authenticated;
