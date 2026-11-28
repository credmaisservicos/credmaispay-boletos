-- requires: audited-sale-contract-fields.sql
-- The prerequisite proves the audited operator/store reads and tenant isolation with the same grants.
select set_config('request.jwt.claims',jsonb_build_object(
  'sub',current_setting('qa.contract.owner'),'role','authenticated','aal','aal2')::text,true);
select set_config('request.headers','{}',true);
set local role authenticated;
do $$
declare
  v_column text;
  v_sale uuid := current_setting('qa.contract.sale')::uuid;
begin
  if not exists (
    select 1 from public.sale_contracts c where c.sale_id=v_sale and c.status='accepted' and c.body_sha256 is not null
  ) then
    raise exception 'contract status and digest must remain readable';
  end if;
  foreach v_column in array array['body','accepted_ip','accepted_user_agent','accepted_pdf_path'] loop
    begin
      execute format('select %I from public.sale_contracts where sale_id = $1',v_column) using v_sale;
      raise exception 'authenticated user read private contract column %', v_column;
    exception when insufficient_privilege then null;
    end;
  end loop;
end;
$$;
reset role;

do $$
declare v_column text;
begin
  foreach v_column in array array['body','accepted_ip','accepted_user_agent','accepted_pdf_path'] loop
    if has_column_privilege('anon','public.sale_contracts',v_column,'SELECT')
      or has_column_privilege('authenticated','public.sale_contracts',v_column,'SELECT')
      or not has_column_privilege('service_role','public.sale_contracts',v_column,'SELECT') then
      raise exception 'incorrect grants for %',v_column;
    end if;
  end loop;
end;
$$;
