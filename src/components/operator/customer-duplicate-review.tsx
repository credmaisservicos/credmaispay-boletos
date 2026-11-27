import type { SupabaseClient } from "@supabase/supabase-js";
import Link from "next/link";
import { z } from "zod";
import { ErrorNote } from "@/components/ui";
import { cpfHref } from "@/lib/security/document-ref.mjs";
import { DUPLICATE_REVIEW_REASONS } from "@/lib/store/customer-duplicate-review";
import { hideCpf } from "@/lib/ui/masks";

const context = z.object({
  reason: z.enum(Object.keys(DUPLICATE_REVIEW_REASONS) as (keyof typeof DUPLICATE_REVIEW_REASONS)[]),
  customers: z.array(z.object({ full_name: z.string(), cpf: z.string().regex(/^\d{11}$/), archived: z.boolean() })).length(2),
});

export async function OperatorCustomerDuplicateReview({ client, ticketId }: { client: SupabaseClient; ticketId: string }) {
  const { data, error } = await client.rpc("operator_customer_duplicate_review", { p_ticket_id: ticketId });
  if (error) return <ErrorNote retry>Não foi possível carregar os cadastros indicados pela loja.</ErrorNote>;
  if (data === null) return null;
  const result = context.safeParse(data);
  if (!result.success) return <ErrorNote>Os cadastros indicados estão indisponíveis para conferência.</ErrorNote>;
  return <section className="support-sheet" aria-labelledby="support-duplicate-review">
    <h2 id="support-duplicate-review">Cadastros indicados pela loja</h2>
    <p>{DUPLICATE_REVIEW_REASONS[result.data.reason]}. Compare as fichas antes de responder à loja.</p>
    <ul className="grid gap-2">{result.data.customers.map((customer, index) => <li key={index}>
      <Link className="table-link" href={cpfHref(customer.cpf)}>{customer.full_name}</Link> · CPF {hideCpf(customer.cpf)}{customer.archived ? " · Arquivado" : ""}
    </li>)}</ul>
    <Link className="button-secondary" href="/operador/cadastros-parecidos">Abrir Cadastros parecidos</Link>
  </section>;
}
