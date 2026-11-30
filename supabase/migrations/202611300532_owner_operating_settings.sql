-- Identity at acceptance: a platform switch makes every new contract require the client's document and selfie
-- (reviewed by an analyst in /operador/identidade) when the app runs with CONTRACT_IDENTITY_CAPTURE_ENABLED=1.
-- Contracts already issued keep their current requirement. The switch starts off; production turns it on as an
-- audited setting change.
alter table public.platform_settings add column contract_identity_required boolean not null default false;

create function private.apply_contract_identity_default()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if (select s.contract_identity_required from public.platform_settings s where s.singleton) then
    new.identity_required:=true;
  end if;
  return new;
end;
$$;
revoke all on function private.apply_contract_identity_default() from public,anon,authenticated,service_role;
create trigger sale_contracts_identity_default before insert on public.sale_contracts
  for each row execute function private.apply_contract_identity_default();
