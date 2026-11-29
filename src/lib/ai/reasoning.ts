/** Reasoning models spend part of max_output_tokens thinking; the effort keeps short answers from coming back empty. */
export const openAiReasoning = (model: string, effort: "low" | "medium") => /^(gpt-5|o\d)/.test(model) ? { reasoning: { effort } } : {};
