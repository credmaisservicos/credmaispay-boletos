CREATE OR REPLACE FUNCTION private.store_payout_identity_verified(p_store_id uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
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
