-- requires: contract-experience.sql
-- That fixture leaves a legacy accepted sale and its administrator's native MFA claims.
set local role authenticated;
do $$
begin
  if not exists (
    select 1 from public.sale_contracts c
    where c.sale_id = current_setting('qa.contract.sale')::uuid and c.status = 'accepted'
      and c.body_sha256 is not null
  ) then
    raise exception 'authorized metadata access regressed';
  end if;
  begin
    perform c.accepted_pdf_path from public.sale_contracts c
      where c.sale_id = current_setting('qa.contract.sale')::uuid;
    raise exception 'authenticated user can read the private PDF key';
  exception when insufficient_privilege then
    null;
  end;
  perform public.audit_sale_contract_access(current_setting('qa.contract.sale')::uuid);
end;
$$;
reset role;

do $$
begin
  if has_column_privilege('anon', 'public.sale_contracts', 'accepted_pdf_path', 'SELECT')
    or has_column_privilege('authenticated', 'public.sale_contracts', 'accepted_pdf_path', 'SELECT')
    or not has_column_privilege('service_role', 'public.sale_contracts', 'accepted_pdf_path', 'SELECT') then
    raise exception 'incorrect contract PDF storage-key grants';
  end if;
  if exists (
    select 1 from pg_attribute a
    where a.attrelid = 'public.sale_contracts'::regclass and a.attnum > 0 and not a.attisdropped
      -- Text and acceptance evidence are read through public.read_audited_sale_contract (migration 510).
      and a.attname not in ('accepted_pdf_path', 'body', 'accepted_ip', 'accepted_user_agent')
      and not has_column_privilege('authenticated', 'public.sale_contracts', a.attnum, 'SELECT')
  ) then
    raise exception 'a column outside the private contract fields lost its read grant';
  end if;
end;
$$;
