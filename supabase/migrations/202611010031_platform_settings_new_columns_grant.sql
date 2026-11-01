-- platform_settings uses column-level SELECT grants: expose the new notice, hours and 2FA columns
-- (stores need the notice and hours; operators read them in settings and the queue).
grant select (notice_text, notice_until, hours_start, hours_end, hours_days, require_operator_mfa) on public.platform_settings to authenticated;
