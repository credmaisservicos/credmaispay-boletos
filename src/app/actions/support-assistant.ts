"use server";

import { routeSupportQuestion, supportAiConfigured } from "@/lib/ai/credit-review";
import { HELP_GUIDES, makeHelpReply, prepareHelp, prepareTutorialHelp } from "@/lib/support-knowledge.mjs";
import { requireStore } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { TUTORIAL_GUIDES } from "@/lib/store/tutorial";

export async function askSupportAssistant(question: string) {
  const { client, membership } = await requireStore(true);
  if (typeof question !== "string" || question.trim().length < 4 || question.length > 1200) return null;
  const prepared = prepareHelp(question, { finance: storeCan(membership, "financeiro"), sales: storeCan(membership, "vender") });
  if (!prepared.canUseTutorial) return makeHelpReply(null, prepared, "guias");

  const accessible = TUTORIAL_GUIDES.filter(guide => guide.access === "todos" ||
    (guide.access === "responsavel" ? membership.role === "store_admin" : storeCan(membership, guide.access)));
  const tutorial = prepared.candidates.length ? null : prepareTutorialHelp(question, accessible);
  const guides = tutorial?.candidates ?? prepared.candidates.map(id => ({ id, title: HELP_GUIDES[id as keyof typeof HELP_GUIDES].title }));
  if (!guides.length) return makeHelpReply(null, prepared, "guias");

  function answer(selected: string | null, mode: "ia" | "guias") {
    if (!tutorial || !selected) return makeHelpReply(selected, prepared, mode);
    const guide = accessible.find(item => item.slug === selected && tutorial.candidates.some(candidate => candidate.id === selected));
    if (!guide) return makeHelpReply(null, prepared, mode);
    return {
      kind: "answer", text: guide.summary, title: guide.title, href: "/loja/tutorial/" + guide.slug,
      mode, category: guide.access === "financeiro" ? "cobranca" : "sistema",
    };
  }

  if (supportAiConfigured()) {
    try {
      const { data: allowed } = await client.rpc("reserve_support_assistant");
      if (allowed === true) return answer(await routeSupportQuestion(tutorial?.clues ?? prepared.clues, guides), "ia");
    } catch {
      // A provider timeout or quota service failure leaves the local guides and human support available.
    }
  }
  return answer((tutorial?.best ?? prepared.best) || null, "guias");
}
