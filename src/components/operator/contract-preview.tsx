"use client";

import { useState } from "react";

const EXAMPLE: Record<string, string> = {
  cliente: "Maria Exemplo", cpf: "000.000.000-00", endereco_cliente: "Rua Exemplo, 100 — Cidade/UF", loja: "Loja Exemplo", documento_loja: "00.000.000/0001-00", endereco_loja: "Av. Exemplo, 200 — Cidade/UF", credora: "Administradora Exemplo", documento_credora: "00.000.000/0002-00", contato_credora: "atendimento@exemplo.invalid", protocolo: "PRÉVIA-0001", produto: "Produto de demonstração", valor_venda: "R$ 1.000,00", entrada: "R$ 200,00", valor_financiado: "R$ 800,00", acrescimo_total: "R$ 80,00", taxa_mensal: "3,28%", taxa_anual: "47,30%", parcelas: "4", frequencia: "mensal", total_parcelas: "R$ 880,00", total_a_prazo: "R$ 1.080,00", vencimentos: "10/12/2026: R$ 220,00; 10/01/2027: R$ 220,00; 10/02/2027: R$ 220,00; 10/03/2027: R$ 220,00", multa: "2%", juros: "1%", data: "06/11/2026",
};

export function ContractPreview() {
  const [body, setBody] = useState<string | null>(null);
  return <div className="grid gap-2">
    <button className="button-secondary" type="button" onClick={() => {
      const input = document.getElementById("contract-body");
      if (input instanceof HTMLTextAreaElement) setBody(input.value.replace(/\{\{([^}]+)\}\}/g, (match, key: string) => EXAMPLE[key] ?? match));
    }}>Ver prévia preenchida</button>
    {body !== null && <section className="detail-card"><h3>Prévia com dados de demonstração</h3><p className="form-microcopy">Exemplo para conferir o texto. Valores e taxas ilustrativos; nenhum contrato é criado.</p><pre className="whitespace-pre-wrap font-sans text-sm">{body}</pre></section>}
  </div>;
}
