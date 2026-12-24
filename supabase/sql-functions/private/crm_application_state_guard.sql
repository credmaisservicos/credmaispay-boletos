CREATE OR REPLACE FUNCTION private.crm_application_state_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if tg_op = 'UPDATE' and old.discarded_at is not null and new.discarded_at is not null then
    raise exception 'restore discarded draft first' using errcode = '55000';
  end if;
  if new.archived_at is not null and new.status not in ('rejected','cancelled','sale_completed') then
    raise exception 'only closed applications can be archived' using errcode = '55000';
  end if;
  if new.discarded_at is not null and (new.status <> 'draft' or new.submitted_at is not null) then
    raise exception 'only unused drafts can be discarded' using errcode = '55000';
  end if;
  return new;
end; $$;
