-- Use the same authorization and verified recipient checks as the invitation action.
-- The detail page only receives the boolean, never the resolved recipient or message.
create function public.store_repurchase_invitation_available(p_customer_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select public.store_repurchase_invitation(p_customer_id) is not null;
$$;
revoke all on function public.store_repurchase_invitation_available(uuid) from public,anon,authenticated,service_role;
grant execute on function public.store_repurchase_invitation_available(uuid) to authenticated;
notify pgrst,'reload schema';
