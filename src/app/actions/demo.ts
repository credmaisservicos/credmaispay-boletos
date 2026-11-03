"use server";

import { redirect } from "next/navigation";
import { getAccessContext } from "@/lib/auth/access";
import { createDemoToken, DEMO_LINK_DAYS } from "@/lib/preview/demo-link";

/** Any operator creates a demo link: the store panel with fictitious, read-only data. Nothing real is exposed. */
export async function createDemoLink(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  const days = Number(formData.get("days"));
  if (!DEMO_LINK_DAYS.includes(days as (typeof DEMO_LINK_DAYS)[number])) redirect("/operador/demonstracao?erro=1");
  const token = createDemoToken(days);
  if (!token) redirect("/operador/demonstracao?erro=1");
  redirect(`/operador/demonstracao?link=${token}&dias=${days}`);
}
