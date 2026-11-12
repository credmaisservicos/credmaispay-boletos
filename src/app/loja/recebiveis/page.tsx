import { redirect } from "next/navigation";

/**
 * Former receivables calendar (store paid as customers paid). With the advance model the store receives the
 * whole sale minus the commission at once, so saved links open Antecipações.
 */
export default function StoreReceivablesPage() {
  redirect("/loja/repasses");
}
