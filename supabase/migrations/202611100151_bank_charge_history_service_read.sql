-- The Asaas webhook (server, service role) checks that a received payment's charge is in the history before
-- settling it. 202611060123 revoked every privilege from service_role, so the check always failed and no Asaas
-- payment could be settled. Read-only: the history stays immutable and written only by the existing functions.
grant select on public.bank_charge_history to service_role;
