"use client";

import { useEffect, useState } from "react";
import { compareContractTemplate, missingContractFields } from "@/lib/contracts/template";

const EXAMPLE: Record<string, string> = {
  cliente: "Maria Exemplo", cpf: "000.000.000-00", endereco_cliente: "Rua Exemplo, 100 — Cidade/UF", loja: "Loja Exemplo", documento_loja: "00.000.000/0001-00", endereco_loja: "Av. Exemplo, 200 — Cidade/UF", credora: "Credora Exemplo", documento_credora: "00.000.000/0002-00", endereco_credora: "Rua Exemplo, 300 — Cidade/UF", contato_credora: "atendimento@exemplo.invalid", protocolo: "PRÉVIA-0001", produto: "Produto de demonstração", valor_venda: "R$ 1.000,00", entrada: "R$ 200,00", valor_financiado: "R$ 800,00", acrescimo_total: "R$ 80,00", taxa_mensal: "3,28%", taxa_anual: "47,30%", cet_anual: "48,08%", parcelas: "4", frequencia: "mensal", total_parcelas: "R$ 880,00", total_a_prazo: "R$ 1.080,00", vencimentos: "10/12/2026: R$ 220,00; 10/01/2027: R$ 220,00; 10/02/2027: R$ 220,00; 10/03/2027: R$ 220,00", multa: "2%", juros: "1% ao mês", data: "06/11/2026",
};

/** Rendered contract with demonstration data; follows the template text as it is typed. */
export function ContractPreview({ initialBody }: { initialBody: string }) {
  const [text, setText] = useState(initialBody);
  useEffect(() => {
    const input = document.getElementById("contract-body");
    if (!(input instanceof HTMLTextAreaElement)) return;
    const sync = () => {
      const missing = missingContractFields(input.value);
      input.setCustomValidity(missing.length ? `Inclua os campos obrigatórios ${missing.join(", ")}.` : "");
      setText(input.value);
    };
    input.addEventListener("input", sync);
    queueMicrotask(sync);
    return () => input.removeEventListener("input", sync);
  }, []);
  const body = text.replace(/\{\{([^}]+)\}\}/g, (match, key: string) => EXAMPLE[key] ?? match);
  const missing = missingContractFields(text);
  const changes = compareContractTemplate(initialBody, text);
  return <>
    {missing.length > 0 && <p className="form-error" role="status">Inclua os campos obrigatórios {missing.join(", ")}.</p>}
    {changes && <section className="detail-card" aria-labelledby="contract-changes-title">
      <h3 id="contract-changes-title">Comparação com a versão em uso</h3>
      <div className="settings-visual-grid">
        <div className="min-w-0"><h4>Em uso</h4><pre className="whitespace-pre-wrap wrap-anywhere font-sans text-sm">{changes.before || "Sem trecho anterior."}</pre></div>
        <div className="min-w-0"><h4>Nova versão</h4><pre className="whitespace-pre-wrap wrap-anywhere font-sans text-sm">{changes.after || "Trecho removido."}</pre></div>
      </div>
    </section>}
    <section className="detail-card" aria-labelledby="contract-preview-title"><h3 id="contract-preview-title">Prévia do contrato</h3><p className="form-microcopy">Valores e taxas de exemplo.</p><pre className="whitespace-pre-wrap wrap-anywhere font-sans text-sm">{body}</pre></section>
  </>;
}

export function LoadContractVersion({ body }: { body: string }) {
  function loadVersion() {
    const input = document.getElementById("contract-body");
    if (!(input instanceof HTMLTextAreaElement)) return;
    input.value = body;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.focus();
  }
  return <button type="button" className="button-secondary" onClick={loadVersion}>Carregar no editor</button>;
}
