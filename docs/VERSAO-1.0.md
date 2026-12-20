# Versão 1.0 — escopo fechado

Registrada em 20/12/2026. Código da 1.0: commit `f6dea6115aac` (tag `v1.0.0`), em produção desde 20/12/2026 16:18 UTC ([registro do release](release/registro/release-f6dea6115aac.md)).

A partir desta data o escopo do app está congelado. O trabalho passa de construção para operação: corrigir o que quebra, atender pedidos reais e cumprir obrigações. Não há mais rodadas de melhoria por iniciativa própria.

## O que a 1.0 inclui

- **Loja:**
  - balcão: solicitação, fichas online, simulação, consulta de CPF e de crédito;
  - venda: aceite do contrato, entrada e resumo;
  - cadastros: clientes, produtos e estoque;
  - financeiro: antecipações, movimento do dia, mensalidade e clientes em atraso;
  - conta: configurações, equipe e ajuda.
- **Operador:**
  - mesa de trabalho: caixa de entrada e pendências;
  - crédito: fila, análise com decisão humana, fichas online e identidade;
  - formalização;
  - cobrança: mesa do dia com cobrança preventiva, atrasos e acordos, parcelas e boletos;
  - financeiro: conciliação, recebimentos por loja, período e previsão, antecipações e fechamento;
  - atendimento e suporte, risco e auditoria, painel gerencial, configurações.
- **Cliente:** app com compras, pagamentos por Pix e boleto, contrato, identidade, atendimento e documentos.
- **Plataforma:**
  - isolamento por loja (RLS);
  - verificação em duas etapas por WhatsApp;
  - backup diário com restauração testada;
  - release por imagem validada, com rollback;
  - ERP no computador em todo o app.

## Condições para declarar a 1.0 concluída

Nenhuma depende de código. O app só é dado como concluído quando as três estiverem cumpridas:

| # | Condição | Responsável | Situação em 20/12 |
| --- | --- | --- | --- |
| 1 | Uma venda real percorre o ciclo completo em produção: ficha, análise, venda, aceite com identidade, cobrança e repasse à loja | Operação | Aberta: a venda de R$ 400 da Ótica Lustosa parou na conferência de identidade; o cliente precisa reenviar |
| 2 | Cópia do backup fora da VPS | Responsável pela infraestrutura | Aberta: `offsite=not_configured`; falta escolher o destino e criar a credencial |
| 3 | Lojas usando no dia a dia | Comercial | Aberta: RX12 CELULARES com 25 fichas online sem atendimento; três cadastros da Ótica Lustosa para unificar |

Ao cumprir cada condição, registre a data nesta tabela.

## Regra de mudanças depois da 1.0

Só entra mudança que se encaixe em um destes casos:

1. **Defeito encontrado em uso real.** Diga o que aconteceu, em qual tela e com qual usuário.
2. **Pedido de uma loja ou do operador.** Descreva o problema de trabalho que a mudança resolve, não só a solução desejada.
3. **Obrigação legal ou de segurança:** LGPD, vulnerabilidade, exigência do provedor financeiro.

Todo o resto (ideias, acabamentos visuais, telas novas, reorganização) vai para a lista abaixo e só é avaliado na revisão mensal, com base no uso real (volume de solicitações, vendas, fichas e chamados).

### Ideias para a revisão mensal

- Cabeçalho das tabelas visível ao rolar listas longas.
- Atualizar `unzipper`/`exceljs` e esconder `x-powered-by` na próxima imagem base (ambos exigem imagem Linux nova).

## Operação contínua

- **Publicação:** pelo fluxo de [release](../deploy/release/README.md), com registro em `docs/release/registro/`.
- **Retenção de releases:** o `activate.sh` mantém os 15 diretórios mais novos. Rode `deploy/release/prune-releases.sh --apply` de vez em quando para limpar imagens antigas (mantém as 6 últimas e nunca a imagem em uso).
- **Saúde:** acompanhe o Monitoramento do sistema no painel do operador e o `docs/SAUDE-PLATAFORMA.md`.
