CREATE OR REPLACE FUNCTION public.store_notification_preferences() RETURNS TABLE(kind text, channel text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p.kind,p.channel from private.disabled_store_notification_channels p
  where p.store_id=(select private.current_store_id()) and p.user_id=(select auth.uid())
$$;
