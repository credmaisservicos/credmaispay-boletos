# Plano de correção

Este plano não foi executado nesta etapa.

## Ordem P1

1. **A-01:** corrigir policies de Storage e criar teste SQL multiunidade para select/delete de objeto registrado.
2. **A-02:** fechar escrita direta em `customers` ou exigir capabilities na policy; cobrir funcionário sem `clientes` e caixa sem `vender`.
3. **A-03:** repetir visibilidade/capacidade dentro de `submit_application`; cobrir proposta alheia em `needs_information`.
4. **A-04:** mapear chargeback para revisão humana, com evento idempotente e teste de webhook.
5. **A-05:** separar duplicidade de evento de pagamento adicional; criar caso de baixa manual + boleto recebido.

## Ordem P2

6. A-06: propagar erros de seleção/persistência do cron de boletos.
7. A-07: definir recuperação de parcelas vencidas e encargos antes da emissão.
8. A-08: versionar mudança de `result`/`surplus` no snapshot.
9. A-09/A-10: selecionar pendências antes do limite, adicionar claim concorrente e definir contrato `submitted`/`in_review`.
10. A-11: validar MFA obrigatório antes de qualquer invite/service role.
11. A-12: separar build/test de release e reduzir `contents`/`packages` por job.

## P3 e higiene

12. A-13: reconciliar `PRODUCT.md`, runbook de visão e limites/configuração aplicada.
13. Resolver o destino das cinco actions sem consumidores encontrados, sem remover funcionalidade por suposição.

## Aceitação mínima

- migrations aplicadas somente em banco isolado e testadas em transação;
- testes SQL novos reproduzem cada cenário P1;
- webhook/cron tests cobrem erro, retry, idempotência e revisão humana;
- lint, typecheck, suíte local, SQL isolado e build passam;
- navegador percorre cada painel com papéis/unidades sintéticos;
- nenhuma alteração de produto introduz recusa automática, bloqueio por IA ou provedor financeiro adicional.
