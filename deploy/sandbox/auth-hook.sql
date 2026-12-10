-- Sandbox only. Install after migrations; this schema is not exposed by the API.
begin;
create schema if not exists sandbox_ops;
revoke all on schema sandbox_ops from public, anon, authenticated, service_role;
create table if not exists sandbox_ops.sms_outbox (
  phone text not null,
  code text not null,
  created_at timestamptz not null default now()
);
revoke all on sandbox_ops.sms_outbox from public, anon, authenticated, service_role;
create or replace function sandbox_ops.capture_sms(event jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare phone text := ltrim(event->'sms'->>'phone', '+');
begin
  if phone not in ('15555550100','15555550101') or phone is null then
    raise exception 'Sandbox delivery accepts only the two synthetic phone numbers';
  end if;
  delete from sandbox_ops.sms_outbox where created_at < now()-interval '10 minutes';
  insert into sandbox_ops.sms_outbox(phone,code) values(phone,event->'sms'->>'otp');
  return '{}'::jsonb;
end; $$;
revoke all on function sandbox_ops.capture_sms(jsonb) from public,anon,authenticated,service_role;
grant usage on schema sandbox_ops to supabase_auth_admin;
grant execute on function sandbox_ops.capture_sms(jsonb) to supabase_auth_admin;
commit;
