-- Two-step verification by message. Supabase Auth sends the code of a phone factor through the Send SMS hook
-- (/api/webhooks/auth-sms); the hook delivers it by WhatsApp or by e-mail, as the person chose on the screen
-- right before asking for the code. The session still reaches aal2, so private.mfa_satisfied is unchanged.

create table public.mfa_channel_choices (
  user_id uuid primary key references auth.users(id) on delete cascade,
  channel text not null check (channel in ('whatsapp', 'email')),
  updated_at timestamptz not null default now()
);
alter table public.mfa_channel_choices enable row level security;
create policy mfa_channel_own_read on public.mfa_channel_choices for select to authenticated using (user_id = (select auth.uid()));
create policy mfa_channel_own_insert on public.mfa_channel_choices for insert to authenticated with check (user_id = (select auth.uid()));
create policy mfa_channel_own_update on public.mfa_channel_choices for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update on public.mfa_channel_choices to authenticated;

-- For the hook only: the phone of the person's latest phone factor (null when there is none, so the hook never
-- sends a code to someone without a phone factor) and the chosen channel.
create function public.mfa_message_target(p_user uuid) returns table (phone text, channel text)
language sql stable security definer set search_path = '' as $$
  select f.phone, coalesce((select c.channel from public.mfa_channel_choices c where c.user_id = p_user), 'whatsapp')
  from auth.mfa_factors f where f.user_id = p_user and f.factor_type = 'phone' and f.phone is not null
  order by f.created_at desc limit 1;
$$;
revoke all on function public.mfa_message_target(uuid) from public, anon, authenticated;
grant execute on function public.mfa_message_target(uuid) to service_role;
