import { z } from "zod";

export const TRANSFER_CONSENT_VERSION = 1;

export const TRANSFER_STATES = {
  awaiting_consent: "Aguardando autorização",
  consented: "Autorizado",
  declined: "Recusado pelo cliente",
  completed: "Transferência concluída",
  cancelled: "Pedido cancelado",
};

const transfer = z.object({
  id: z.uuid(), destination_name: z.string(), available: z.boolean(),
  status: z.enum(["awaiting_consent", "consented", "declined", "completed", "cancelled"]),
  requested_at: z.iso.datetime({ offset: true }), consented_at: z.iso.datetime({ offset: true }).nullable(),
  completed_at: z.iso.datetime({ offset: true }).nullable(),
});

export const storeCustomerTransferSchema = z.object({
  source_available: z.boolean(), latest: transfer.extend({ duplicate: z.boolean() }).nullable(),
  branches: z.array(z.object({ id: z.uuid(), name: z.string() })),
});

export const portalCustomerTransferSchema = z.array(transfer.extend({ source_name: z.string() })).max(20);
