CREATE OR REPLACE FUNCTION public.store_notification_recipients(p_store_id uuid, p_kind text, p_channel text, p_user_ids uuid[]) RETURNS uuid[]
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_store_id is null or not private.store_notice_channel_supported(p_kind,p_channel) then
    raise exception 'unsupported notice channel or unit' using errcode='22023';
  end if;
  return array(select distinct u.user_id from unnest(p_user_ids) as u(user_id)
    where u.user_id is not null and not exists(select 1 from private.disabled_store_notification_channels p
      where p.store_id=p_store_id and p.user_id=u.user_id and p.kind=p_kind and p.channel=p_channel));
end $$;
