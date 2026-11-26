alter table public.store_customer_notes add column done_changed_at timestamptz;

-- Version each transition so Undo cannot reopen a later completion of the same reminder.
create function private.version_store_note_completion()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.done is distinct from old.done then new.done_changed_at := clock_timestamp(); end if;
  return new;
end $$;

revoke all on function private.version_store_note_completion() from public, anon, authenticated;
create trigger store_note_completion_version before update of done on public.store_customer_notes
  for each row execute function private.version_store_note_completion();
