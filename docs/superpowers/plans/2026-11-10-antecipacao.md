# Antecipação à loja, entrada pela CredMais e receita de ótica

Decisões do usuário (2026-11-10):

- A loja não recebe repasse por parcela. A CredMais antecipa **95% do valor total da venda** (R$ 1.000 → R$ 950) em até 24 h.
- A antecipação é liberada com **venda concluída e contrato aceito**; se a venda tem entrada, também com a **entrada confirmada**.
- A **entrada vai para a CredMais**: Pix (QR do Asaas) ou cartão de crédito pelo Asaas. Em dinheiro na loja, a loja faz Pix da entrada à CredMais pelo sistema; a antecipação continua integral.
- O **financeiro aprova** cada antecipação numa fila e o sistema transfere por Pix pelo Asaas para a chave da loja.
- Inadimplência é risco da CredMais.
- Ótica: venda de óculos de grau permite anexar a receita (PDF ou imagem) ao pedido.

## Lotes

1. [ ] Webhook: pagamento de cobrança não vinculada não trava a fila sequencial; vai para revisão do operador (migration 152). Teste sandbox completo dos métodos de cobrança.
2. [ ] Antecipação: cálculo, liberação, fila do financeiro, transferência Asaas, baixa por webhook; fim do repasse por parcela; telas da loja e do operador.
3. [ ] Entrada por cartão (link Asaas) e entrada em dinheiro com Pix da loja.
4. [ ] Ótica: receita anexada ao pedido.

Cada lote: migration com backup e `psql -v ON_ERROR_STOP=1 --single-transaction`, deploy do mesmo commit, teste `tests/e2e/sandbox-asaas.mjs` no sandbox.
