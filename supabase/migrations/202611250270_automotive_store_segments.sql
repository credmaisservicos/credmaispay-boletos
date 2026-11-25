-- Expand store registration, catalog and invitations to the two automotive segments.
set local lock_timeout = '5s';

alter table public.stores
  drop constraint stores_segment_check,
  add constraint stores_segment_check check (segment is null or segment in (
    'otica', 'moveis', 'colchoes', 'eletro', 'celulares', 'informatica', 'roupas', 'calcados', 'joias', 'cosmeticos',
    'materiais_construcao', 'motos_bicicletas', 'auto_pecas', 'oficina', 'pneus', 'esportes', 'instrumentos', 'pet',
    'saude', 'beleza', 'educacao', 'servicos', 'outro'));

alter table public.store_products
  drop constraint store_products_niche_check,
  add constraint store_products_niche_check check (niche is null or niche in (
    'otica', 'moveis', 'colchoes', 'eletro', 'celulares', 'informatica', 'roupas', 'calcados', 'joias', 'cosmeticos',
    'materiais_construcao', 'motos_bicicletas', 'auto_pecas', 'oficina', 'pneus', 'esportes', 'instrumentos', 'pet',
    'saude', 'beleza', 'educacao', 'servicos'));

alter table public.store_signup_invites
  drop constraint store_signup_invites_segment_check,
  add constraint store_signup_invites_segment_check check (segment is null or segment in (
    'otica', 'moveis', 'eletro', 'celulares', 'informatica', 'roupas', 'calcados', 'joias', 'materiais_construcao',
    'motos_bicicletas', 'auto_pecas', 'oficina', 'pneus', 'saude', 'beleza', 'educacao', 'servicos', 'outro'));

create or replace function public.create_targeted_store_signup_invite(
  p_token_hash text, p_label text, p_days integer, p_target_email text, p_segment text,
  p_segment_other text, p_parent_store_id uuid, p_commission_rate_bps integer,
  p_monthly_fee_cents bigint, p_setup_fee_cents bigint
)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid; v_email text := lower(trim(coalesce(p_target_email, ''))); v_parent public.stores;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if coalesce(p_token_hash, '') !~ '^[0-9a-f]{64}$' or coalesce(p_days, 0) not between 1 and 30
    or (v_email <> '' and v_email !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$')
    or p_segment is not null and p_segment not in ('otica', 'moveis', 'eletro', 'celulares', 'informatica', 'roupas', 'calcados', 'joias', 'materiais_construcao', 'motos_bicicletas', 'auto_pecas', 'oficina', 'pneus', 'saude', 'beleza', 'educacao', 'servicos', 'outro')
    or (p_segment = 'outro' and nullif(trim(coalesce(p_segment_other, '')), '') is null)
    or (p_segment is distinct from 'outro' and nullif(trim(coalesce(p_segment_other, '')), '') is not null)
    or (p_commission_rate_bps is not null and p_commission_rate_bps not between 0 and 10000)
    or (p_monthly_fee_cents is not null and p_monthly_fee_cents < 0)
    or (p_setup_fee_cents is not null and p_setup_fee_cents not between 0 and 10000000) then
    raise exception 'invalid invite' using errcode = '22023';
  end if;
  if p_parent_store_id is not null then
    if v_email = '' or p_segment is distinct from 'otica'
      or p_commission_rate_bps is not null or p_monthly_fee_cents is not null or p_setup_fee_cents is not null then
      raise exception 'invalid branch invite' using errcode = '22023';
    end if;
    select * into v_parent from public.stores where id = p_parent_store_id for share;
    if not found or not v_parent.active or v_parent.parent_store_id is not null or v_parent.segment is distinct from 'otica'
      or v_parent.payout_method is distinct from 'pix' or nullif(trim(v_parent.payout_destination), '') is null
      or v_parent.payout_pix_key_type is null then
      raise exception 'parent store payout unavailable' using errcode = '22023';
    end if;
  end if;
  insert into public.store_signup_invites (token_hash, label, created_by, expires_at, target_email, segment, segment_other,
    parent_store_id, commission_rate_bps, monthly_fee_cents, setup_fee_cents)
  values (p_token_hash, nullif(left(trim(coalesce(p_label, '')), 120), ''), (select auth.uid()), now() + make_interval(days => p_days),
    nullif(v_email, ''), p_segment, case when p_segment = 'outro' then left(trim(p_segment_other), 80) end,
    p_parent_store_id, p_commission_rate_bps, p_monthly_fee_cents, p_setup_fee_cents)
  returning id into v_id;
  insert into public.audit_events (actor_id, event_type, details)
  values ((select auth.uid()), 'store.signup_invited', jsonb_build_object('invite_id', v_id, 'label', p_label, 'days', p_days,
    'targeted', v_email <> '', 'parent_store_id', p_parent_store_id, 'segment', p_segment,
    'fee_exemption', p_commission_rate_bps = 0 and p_monthly_fee_cents = 0 and p_setup_fee_cents = 0));
  return v_id;
end; $$;
