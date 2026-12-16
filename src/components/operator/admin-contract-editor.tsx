"use client";

import { useEffect, useState } from "react";
import { compareContractTemplate, missingContractFields } from "@/lib/contracts/template";

const SAMPLE: Record<string, string> = {
  cliente: "Maria Exemplo", cpf: "000.000.000-00", endereco_cliente: "Rua Exemplo, 100 — Cidade/UF", loja: "Loja Exemplo", documento_loja: "00.000.000/0001-00", endereco_loja: "Av. Exemplo, 200 — Cidade/UF", credora: "Credora Exemplo", documento_credora: "00.000.000/0002-00", endereco_credora: "Rua Exemplo, 300 — Cidade/UF", contato_credora: "atendimento@exemplo.invalid", protocolo: "PRÉVIA-0001", produto: "Produto de demonstração", valor_venda: "R$ 1.000,00", entrada: "R$ 200,00", valor_financiado: "R$ 800,00", acrescimo_total: "R$ 80,00", taxa_mensal: "3,28%", taxa_anual: "47,30%", cet_anual: "48,08%", parcelas: "4", frequencia: "mensal", total_parcelas: "R$ 880,00", total_a_prazo: "R$ 1.080,00", vencimentos: "10/12/2026: R$ 220,00; 10/01/2027: R$ 220,00; 10/02/2027: R$ 220,00; 10/03/2027: R$ 220,00", multa: "2%", juros: "1% ao mês", data: "06/11/2026",
};

export function AdminContractPreview({ initialBody }: { initialBody: string }) {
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
  const missing = missingContractFields(text);
  const changes = compareContractTemplate(initialBody, text);
  const preview = text.replace(/\{\{([^}]+)\}\}/g, (match, key: string) => SAMPLE[key] ?? match);
  return <div className="a2-contract-preview-stack">
    {missing.length > 0 && <p className="a2-alert is-warning" role="status">Inclua os campos obrigatórios: {missing.join(", ")}.</p>}
    {changes && <details className="a2-contract-diff"><summary>Ver diferença em relação à versão atual</summary><div><section><h3>Em uso</h3><pre>{changes.before || "Sem trecho anterior."}</pre></section><section><h3>Nova versão</h3><pre>{changes.after || "Trecho removido."}</pre></section></div></details>}
    <details className="a2-contract-preview"><summary>Prévia com valores de exemplo</summary><pre>{preview}</pre></details>
  </div>;
}

export function AdminLoadContractVersion({ body }: { body: string }) {
  return <button className="a2-button is-secondary" type="button" onClick={() => {
    const input = document.getElementById("contract-body");
    if (!(input instanceof HTMLTextAreaElement)) return;
    input.value = body;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    input.focus();
  }}>Carregar no editor</button>;
}
