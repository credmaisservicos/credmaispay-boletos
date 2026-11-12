import { notFound, redirect } from "next/navigation";
import { requireOperator } from "@/lib/operator/context";
import { cpfHref } from "@/lib/security/document-ref.mjs";

/** Old address with the CPF in the path: still works, but moves at once to the opaque reference. */
export default async function LegacyCpfPage({ params, searchParams }: { params: Promise<{ cpf: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [{ cpf: raw }, query] = await Promise.all([params, searchParams]);
  const cpf = raw.replace(/\D/g, "");
  if (cpf.length !== 11) notFound();
  await requireOperator();
  const flags = new URLSearchParams(Object.entries(query).flatMap(([key, value]) => typeof value === "string" ? [[key, value]] : []));
  redirect(cpfHref(cpf, flags.size ? `?${flags}` : ""));
}
