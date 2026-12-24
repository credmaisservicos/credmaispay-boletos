CREATE OR REPLACE FUNCTION public.set_store_notification_preference(p_expected_store_id uuid, p_kind text, p_channel text, p_enabled boolean) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_unit uuid:=(select private.current_store_id()); v_user uuid:=(select auth.uid());
begin
  if v_unit is null or v_user is null or v_unit is distinct from p_expected_store_id or public.store_access_terms_required() then
    raise exception 'active unit required' using errcode='42501';
  end if;
  if p_enabled is null or not private.store_notice_channel_supported(p_kind,p_channel) then
    raise exception 'unsupported notice channel' using errcode='22023';
  end if;
  if (p_kind in ('monthly_summary','setup_block_warning') and not private.is_store_admin())
    or (left(p_kind,7)='credit_' and not private.store_can('propostas_ler'))
    or (p_kind='payout_completed' and not private.store_can('repasses_ler')) then
    raise exception 'notice not available for this role' using errcode='42501';
  end if;
  if p_enabled then
    delete from private.disabled_store_notification_channels p
    where p.store_id=v_unit and p.user_id=v_user and p.kind=p_kind and p.channel=p_channel;
  else
    insert into private.disabled_store_notification_channels(store_id,user_id,kind,channel)
    values(v_unit,v_user,p_kind,p_channel) on conflict do nothing;
  end if;
  return true;
end $$;
