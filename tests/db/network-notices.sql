-- requires: store-network-overview.sql
select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.owner'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
select set_config('request.headers', jsonb_build_object('x-active-store', current_setting('qa.net.root'))::text, true);
set local role authenticated;
do $$declare v_id uuid; begin
  begin
    perform public.create_network_notice('Aviso QA', 'Texto do aviso', array[current_setting('qa.net.other')::uuid]);
    raise exception 'notice sent to a store outside the network';
  exception when insufficient_privilege then null; end;
  v_id := public.create_network_notice('Aviso QA', 'Conferir o estoque de lentes até sexta.', array[current_setting('qa.net.branch')::uuid]);
  perform set_config('qa.nn.notice', v_id::text, true);
  if exists (select 1 from public.unit_network_notices()) then raise exception 'matrix received a notice sent only to the branch'; end if;
end$$;
reset role;

select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.local'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
select set_config('request.headers', '{}', true);
set local role authenticated;
do $$begin
  if (select count(*) from public.unit_network_notices() where read_at is null) <> 1 then raise exception 'branch did not see the unread notice'; end if;
  perform public.mark_network_notice_read(current_setting('qa.nn.notice')::uuid);
  perform public.mark_network_notice_read(current_setting('qa.nn.notice')::uuid);
  if exists (select 1 from public.unit_network_notices() where read_at is null) then raise exception 'read mark not saved'; end if;
  begin perform public.network_notices_overview(); raise exception 'branch admin read the network notices overview';
  exception when insufficient_privilege then null; end;
  begin perform 1 from public.network_notices; raise exception 'direct table read';
  exception when insufficient_privilege then null; end;
end$$;
reset role;

select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.owner'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
select set_config('request.headers', jsonb_build_object('x-active-store', current_setting('qa.net.root'))::text, true);
set local role authenticated;
do $$declare v jsonb; begin
  v := public.network_notices_overview()->'items'->0->'targets'->0;
  if v->>'store_id' <> current_setting('qa.net.branch') or v->>'read_at' is null then raise exception 'read confirmation missing: %', v; end if;
  perform public.archive_network_notice(current_setting('qa.nn.notice')::uuid);
end$$;
reset role;
select set_config('request.jwt.claims', jsonb_build_object('sub', current_setting('qa.net.local'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
select set_config('request.headers', '{}', true);
set local role authenticated;
do $$begin
  if exists (select 1 from public.unit_network_notices()) then raise exception 'archived notice still shown'; end if;
end$$;
reset role;
