-- requires: payout-search-paging.sql
do $$
declare
  v_owner uuid:=(select id from qa_payout_users where kind='admin_a');
  v_other uuid:=(select id from qa_payout_users where kind='admin_b');
  v_late uuid:=(select payout_id from qa_payout_keys where n=1001);
  v_on_time uuid:=(select payout_id from qa_payout_keys where n=1002);
  v_open uuid:=(select payout_id from qa_payout_keys where n=1);
  v_read jsonb;
  v_first jsonb;
  v_second jsonb;
  v_manifest jsonb;
  v_at timestamptz;
  v_last jsonb;
  v_digest text;
begin
  if has_function_privilege('anon','public.store_payout_statement(integer,text,text[],text,date,date,text,boolean)','execute') then
    raise exception 'anonymous advance statement access';
  end if;
  update public.store_payouts set approved_at='2026-11-09T13:00:00Z',completed_at='2026-11-11T02:59:59Z' where id=v_late;
  update public.store_payouts set approved_at='2026-11-10T03:00:00Z',completed_at='2026-11-11T03:00:00Z' where id=v_on_time;
  update public.store_payouts set approved_at=now()-interval '25 hours' where id=v_open;

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_owner,'aal','aal2')::text,true);
  set local role authenticated;
  v_read:=public.store_payout_statement(1,'',null,'entry','2026-11-11','2026-11-11','credito',false);
  if v_read->>'count' is distinct from '1' or v_read->'rows'->0->>'id' is distinct from v_on_time::text
    or v_read->'rows'->0->>'is_late' is distinct from 'false' then raise exception 'local credit day or exact 24-hour boundary failed: %',v_read; end if;
  if public.store_payout_statement(1,'',null,'entry','2026-11-11','2026-11-11','geracao',false)->>'count' is distinct from '0' then
    raise exception 'the generated date filter reused the credit date';
  end if;
  v_read:=public.store_payout_statement(1,'',null,null,null,null,'geracao',true);
  if v_read->>'count' is distinct from '2' or not exists(select 1 from jsonb_array_elements(v_read->'rows') r
    where r->>'id'=v_late::text and (r->>'expected_at')::timestamptz='2026-11-10T13:00:00Z')
    or not exists(select 1 from jsonb_array_elements(v_read->'rows') r where r->>'id'=v_open::text) then
    raise exception 'the late filter missed an open or completed advance, or inferred approval';
  end if;

  v_first:=public.store_payout_statement_export('Payout Search Broad QA',null,null,null,null,'geracao',false,null,null,null,false);
  v_at:=(v_first->>'at')::timestamptz;
  v_last:=v_first->'rows'->999->'row';
  v_second:=public.store_payout_statement_export('Payout Search Broad QA',null,null,null,null,'geracao',false,v_at,
    (v_last->>'created_at')::timestamptz,(v_last->>'id')::uuid,false);
  v_manifest:=public.store_payout_statement_export('Payout Search Broad QA',null,null,null,null,'geracao',false,v_at,null,null,true);
  select encode(sha256(convert_to(string_agg(r.value->>'digest','' order by r.seq),'UTF8')),'hex') into v_digest
  from jsonb_array_elements((v_first->'rows')||(v_second->'rows')) with ordinality r(value,seq);
  if jsonb_array_length(v_first->'rows')<>1000 or jsonb_array_length(v_second->'rows')<>205 or v_manifest->>'count' is distinct from '1205'
    or v_manifest->>'digest' is distinct from v_digest then raise exception 'export pages omitted, duplicated or reordered rows'; end if;
  reset role;
  update public.store_payouts set completed_at='2026-11-11T03:01:00Z' where id=v_on_time;
  set local role authenticated;
  v_read:=public.store_payout_statement_export('Payout Search Broad QA',null,null,null,null,'geracao',false,v_at,null,null,true);
  if v_read->>'count' is distinct from '1205' or v_read->>'digest' is not distinct from v_digest then
    raise exception 'same-count statement changes were not detected';
  end if;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_other,'aal','aal2')::text,true);
  v_read:=public.store_payout_statement_export('Payout Search Broad QA',null,null,null,null,'geracao',false,v_at,null,null,true);
  if v_read->>'count' is distinct from '1' then raise exception 'export leaked another store ledger'; end if;
  reset role;
end;
$$;
