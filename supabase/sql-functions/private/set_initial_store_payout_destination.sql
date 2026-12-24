CREATE OR REPLACE FUNCTION private.set_initial_store_payout_destination(p_store_id uuid, p_method text, p_destination text, p_pix_key_type text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_method is null or p_method not in ('transfer', 'pix') or nullif(trim(p_destination), '') is null or length(p_destination) > 140
    or (p_method = 'pix' and (p_pix_key_type is null or p_pix_key_type not in ('CPF', 'CNPJ', 'EMAIL', 'PHONE', 'RANDOM'))) then
    raise exception 'invalid payout destination' using errcode = '22023';
  end if;
  if exists (select 1 from public.stores where id = p_store_id and parent_store_id is not null) then
    raise exception 'branch payout is inherited from its parent store' using errcode = '22023';
  end if;
  update public.stores set payout_method = p_method, payout_destination = trim(p_destination),
    payout_pix_key_type = case when p_method = 'pix' then p_pix_key_type else null end where id = p_store_id;
  if not found then raise exception 'store not found' using errcode = 'P0002'; end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (p_store_id, (select auth.uid()), 'store.payout_destination_updated', jsonb_build_object('method', p_method));
end; $$;
