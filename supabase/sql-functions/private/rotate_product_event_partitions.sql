CREATE OR REPLACE FUNCTION private.rotate_product_event_partitions() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_month date:=date_trunc('month',now() at time zone 'UTC')::date;
  v_start date;
  v_end date;
  v_name text;
  v_removed integer:=0;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('product-event-partitions',0)) then return 0; end if;
  for v_offset in 0..2 loop
    v_start:=(v_month+make_interval(months=>v_offset))::date;
    v_end:=(v_start+interval '1 month')::date;
    v_name:='product_events_'||to_char(v_start,'YYYYMM');
    if to_regclass(format('private.%I',v_name)) is null then
      execute format('create table private.%I partition of private.product_events for values from (%L) to (%L)',
        v_name,(v_start::timestamp at time zone 'UTC'),(v_end::timestamp at time zone 'UTC'));
      execute format('alter table private.%I enable row level security',v_name);
      execute format('revoke all on private.%I from public,anon,authenticated,service_role',v_name);
    end if;
  end loop;
  for v_name in
    select c.relname from pg_inherits i join pg_class c on c.oid=i.inhrelid join pg_namespace n on n.oid=c.relnamespace
    where i.inhparent='private.product_events'::regclass and n.nspname='private'
    and c.relname ~ '^product_events_[0-9]{6}$'
    and right(c.relname,6)<to_char(v_month-interval '12 months','YYYYMM')
  loop
    execute format('drop table private.%I',v_name);
    v_removed:=v_removed+1;
  end loop;
  return v_removed;
end;
$_$;
