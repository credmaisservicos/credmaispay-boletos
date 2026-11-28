import { z } from "zod";

const cents = z.int().nonnegative();
const day = z.iso.date();
const received = z.object({ day, cents });
const bucket = received.extend({
  kind: z.enum(["awaiting", "expected"]),
  count: z.int().positive(),
  first_generated: day,
  last_generated: day,
  application_id: z.uuid().nullable(),
});
const calendarSchema = z.object({
  landed: z.array(received).max(31),
  planning: z.array(bucket).max(62),
  undated_cents: cents,
});
export const PAYOUT_CREDIT_PAGE_SIZE = 10;
const creditSchema = z.object({
  count: z.int().nonnegative(), cents, page: z.int().positive(),
  rows: z.array(z.object({
    id: z.uuid(), amount_cents: cents, completed_at: z.iso.datetime({ offset: true }), application_id: z.uuid().nullable(),
  })).max(PAYOUT_CREDIT_PAGE_SIZE),
});

export const readPayoutCalendar = (data: unknown) => calendarSchema.safeParse(data).data ?? null;
export const readPayoutCreditPage = (data: unknown) => creditSchema.safeParse(data).data ?? null;
