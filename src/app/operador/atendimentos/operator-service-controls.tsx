"use client";

import { useEffect, useState } from "react";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { BULK_REPLY_LIMIT } from "@/lib/operator/bulk-reply";
import { submitSearch } from "@/app/actions/search";
import { hasPreviewBrowserMarker } from "@/lib/preview/policy.mjs";
import type { FormHTMLAttributes, ReactNode } from "react";

export type SavedReply = { id: string; title: string; body: string };

export function AdminSearchForm({ to, children, ...props }: Omit<FormHTMLAttributes<HTMLFormElement>, "action" | "method"> & { to: string; children: ReactNode }) {
  const [preview, setPreview] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the cookie is available only in the browser.
  useEffect(() => setPreview(hasPreviewBrowserMarker(document.cookie)), []);
  return <form {...props} {...(preview ? { action: to, method: "get" as const } : { action: submitSearch })}>{!preview && <input type="hidden" name="to" value={to} />}{children}</form>;
}

function fillReply(body: string, vars: { nome?: string; loja?: string; protocolo?: string }) {
  const values: Record<string, string | undefined> = { nome: vars.nome, primeiro_nome: vars.nome?.split(" ")[0], loja: vars.loja, protocolo: vars.protocolo };
  return body.replace(/\{(nome|primeiro_nome|loja|protocolo)\}/g, (match, key: string) => values[key] || match);
}

export function AdminQuickReplies({ target, replies, vars = {} }: { target: string; replies: SavedReply[]; vars?: { nome?: string; loja?: string; protocolo?: string } }) {
  if (!replies.length) return null;
  return <label className="a2-field">Resposta pronta<select className="a2-select" aria-label="Inserir resposta pronta" defaultValue="" onChange={(event) => {
    const reply = replies.find((item) => item.id === event.target.value);
    const field = document.getElementById(target);
    if (reply && field instanceof HTMLTextAreaElement) {
      const text = fillReply(reply.body, vars);
      field.value = field.value ? `${field.value}\n${text}` : text;
      field.focus();
    }
    event.target.value = "";
  }}>
    <option value="">Escolher resposta…</option>
    {replies.map((reply) => <option key={reply.id} value={reply.id}>{reply.title}</option>)}
  </select></label>;
}

export function AdminBulkReplySubmit({ formId }: { formId: string }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const read = () => setCount(document.querySelectorAll(`input[name="ids"][form="${formId}"]:checked`).length);
    read();
    document.addEventListener("change", read);
    return () => document.removeEventListener("change", read);
  }, [formId]);
  const over = count - BULK_REPLY_LIMIT;
  return <div className="a2-bulk-reply-submit"><AdminSubmit className="is-secondary" pendingLabel="Respondendo…" disabled={over > 0}>Responder selecionados</AdminSubmit><small role="status" data-over={over > 0}>{count} marcados de até {BULK_REPLY_LIMIT}{over > 0 ? `. Desmarque ${over} para continuar.` : ""}</small></div>;
}

export function AdminReplyDraftGuard() {
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank" || link.origin !== window.location.origin) return;
      const nextParams = new URL(link.href).searchParams;
      const next = nextParams.get("abrir") ?? nextParams.get("pedido");
      const draft = document.querySelector<HTMLTextAreaElement>("textarea[name=response]");
      const currentParams = new URLSearchParams(window.location.search);
      const current = currentParams.get("abrir") ?? currentParams.get("pedido");
      if (!draft?.value.trim() || next === current) return;
      if (!window.confirm("A resposta escrita para este cliente será descartada. Continuar?")) { event.preventDefault(); event.stopPropagation(); }
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  return null;
}
