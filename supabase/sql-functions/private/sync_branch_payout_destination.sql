CREATE OR REPLACE FUNCTION private.sync_branch_payout_destination() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_parent public.stores;
begin
  if new.parent_store_id is not null then
    select * into v_parent from public.stores where id = new.parent_store_id;
    if not found or v_parent.payout_method is distinct from 'pix'
      or nullif(trim(v_parent.payout_destination), '') is null or v_parent.payout_pix_key_type is null then
      raise exception 'parent store payout unavailable' using errcode = '22023';
    end if;
    new.payout_method := v_parent.payout_method;
    new.payout_destination := v_parent.payout_destination;
    new.payout_pix_key_type := v_parent.payout_pix_key_type;
  elsif exists (select 1 from public.stores where parent_store_id = new.id)
    and (new.payout_method is distinct from 'pix' or nullif(trim(new.payout_destination), '') is null or new.payout_pix_key_type is null) then
    raise exception 'parent store must retain an active Pix destination while branches are linked' using errcode = '22023';
  end if;
  return new;
end; $$;
