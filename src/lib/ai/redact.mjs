/**
 * Removes personal data a store user may type (CPF, CNPJ, phone, e-mail, long card/bank numbers) before any text
 * leaves the server for an AI provider. Plain module so the tests import it directly.
 * @param {string} text
 */
export function redactPersonalData(text) {
  return String(text)
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[e-mail removido]")
    .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, "[CNPJ removido]")
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, "[CPF removido]")
    .replace(/(\+?55\s?)?\(?\b\d{2}\)?[\s-]?9?\d{4}[\s-]?\d{4}\b/g, "[telefone removido]")
    .replace(/\b\d{12,}\b/g, "[número removido]");
}
