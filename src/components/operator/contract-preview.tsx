"use client";

import { useEffect, useState } from "react";

const EXAMPLE: Record<string, string> = {
  cliente: "Maria Exemplo", cpf: "000.000.000-00", endereco_cliente: "Rua Exemplo, 100 — Cidade/UF", loja: "Loja Exemplo", documento_loja: "00.000.000/0001-00", endereco_loja: "Av. Exemplo, 200 — Cidade/UF", credora: "Administradora Exemplo", documento_credora: "00.000.000/0002-00", contato_credora: "atendimento@exemplo.invalid", protocolo: "PRÉVIA-0001", produto: "Produto de demonstração", valor_venda: "R$ 1.000,00", entrada: "R$ 200,00", valor_financiado: "R$ 800,00", acrescimo_total: "R$ 80,00", taxa_mensal: "3,28%", taxa_anual: "47,30%", parcelas: "4", frequencia: "mensal", total_parcelas: "R$ 880,00", total_a_prazo: "R$ 1.080,00", vencimentos: "10/12/2026: R$ 220,00; 10/01/2027: R$ 220,00; 10/02/2027: R$ 220,00; 10/03/2027: R$ 220,00", multa: "2%", juros: "1%", data: "06/11/2026",
};

/** Rendered contract with demonstration data; follows the template text as it is typed. */
export function ContractPreview({ initialBody }: { initialBody: string }) {
  const [text, setText] = useState(initialBody);
  useEffect(() => {
    const input = document.getElementById("contract-body");
    if (!(input instanceof HTMLTextAreaElement)) return;
    const sync = () => setText(input.value);
    input.addEventListener("input", sync);
    queueMicrotask(sync);
    return () => input.removeEventListener("input", sync);
  }, []);
  const body = text.replace(/\{\{([^}]+)\}\}/g, (match, key: string) => EXAMPLE[key] ?? match);
  return <section className="detail-card" aria-labelledby="contract-preview-title"><h3 id="contract-preview-title">Prévia do contrato, ao vivo</h3><p className="form-microcopy">Exemplo para conferir o texto enquanto você edita. Valores e taxas ilustrativos; nenhum contrato é criado. Campos que continuam entre chaves não são reconhecidos.</p><pre className="whitespace-pre-wrap font-sans text-sm">{body}</pre></section>;
}
