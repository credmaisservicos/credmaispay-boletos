CREATE OR REPLACE FUNCTION private.track_bank_charge() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_row jsonb;
begin
  if tg_op = 'UPDATE' then
    v_row := to_jsonb(old);
    perform private.remember_bank_charge(v_row->>tg_argv[1], tg_argv[0], (v_row->>'id')::uuid,
      (v_row->>'store_id')::uuid, (v_row->>tg_argv[2])::bigint, (v_row->>tg_argv[3])::timestamptz);
  end if;
  v_row := to_jsonb(new);
  perform private.remember_bank_charge(v_row->>tg_argv[1], tg_argv[0], (v_row->>'id')::uuid,
    (v_row->>'store_id')::uuid, (v_row->>tg_argv[2])::bigint, (v_row->>tg_argv[3])::timestamptz);
  return new;
end $$;
