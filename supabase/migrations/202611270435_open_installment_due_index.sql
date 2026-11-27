-- Date-driven queries span all stores and cannot use the store-first index efficiently.
create index installments_open_due_idx on public.installments (due_on, id)
  where status not in ('paid', 'cancelled') and agreement_id is null;
