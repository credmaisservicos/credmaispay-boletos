import { redirect } from "next/navigation";
import { requireStore } from "@/lib/store/context";

/** Stores do not bill customers (CredMaisPay does). Old links land on the store payouts page. */
export default async function StoreBillingRedirect() {
  await requireStore();
  redirect("/loja/repasses");
}
