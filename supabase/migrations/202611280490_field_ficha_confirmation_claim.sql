-- Earlier fichas could already have generated a notice. Leave them closed for another automatic delivery.
alter table public.pre_applications add column field_confirmation_claimed_at timestamptz default now();
alter table public.pre_applications alter column field_confirmation_claimed_at drop default;

create function public.claim_field_ficha_confirmation(p_id uuid)
returns boolean
language sql
security definer
set search_path = ''
as $$
  with claimed as (
    update public.pre_applications pa
    set field_confirmation_claimed_at = now()
    where pa.id = p_id
      and pa.source = 'equipe_rua'
      and pa.upload_session_id is not null
      and pa.field_agent_id = (select private.current_field_agent())
      and pa.field_confirmation_claimed_at is null
    returning 1
  )
  select exists(select 1 from claimed);
$$;

revoke all on function public.claim_field_ficha_confirmation(uuid) from public, anon, authenticated;
grant execute on function public.claim_field_ficha_confirmation(uuid) to authenticated;
notify pgrst, 'reload schema';
