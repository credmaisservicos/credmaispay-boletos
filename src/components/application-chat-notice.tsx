"use client";

import { useSearchParams } from "next/navigation";

/** Result of the chat file upload (the upload route comes back with ?anexo=). */
export function ApplicationChatNotice({ messages }: { messages: Record<string, string> }) {
  const flag = useSearchParams().get("anexo");
  if (!flag) return null;
  if (flag === "1") return <p className="info-banner" role="status">Arquivo enviado na conversa.</p>;
  return <p className="form-error" role="alert">{messages[flag] ?? messages.erro}</p>;
}
