# QA com dados sintéticos

> Execução autorizada por “FAÇA”; escopo atualizado pelo usuário para testes em produção, preservando a loja real. WSL proibido pelo usuário durante a execução.

**Objetivo:** validar proposta, documentos, decisão, contrato, venda e recebimento com duas lojas de QA.

**Arquitetura final:** cadastros temporários para validar Auth, páginas e documentos na aplicação implantada; funções de negócio reais em transação revertida; limpeza restrita ao manifesto de IDs. Nenhuma configuração de provedor ou regra global alterada.

## Execução

- [x] Mapear instruções, integrações, disparos automáticos e riscos para a loja real.
- [x] Validar 77 testes Node; preparar e validar ambiente local antes da restrição a WSL.
- [x] Encerrar Docker Desktop local após a instrução do usuário e registrar a restrição em AGENTS.md.
- [x] Registrar linha de base da produção e hash do cadastro da loja real.
- [x] Criar duas lojas e cinco usuários sintéticos; executar 15 verificações HTTP/Auth/Storage.
- [x] Executar 11 verificações das funções reais de negócio em transação com rollback, incluindo geração diferida de contrato, aceite, RLS e baixa idempotente.
- [x] Remover seis arquivos, lojas, cadastros e cinco usuários temporários; confirmar ausência de sessões e efeitos financeiros.
- [x] Confirmar saúde, preservação da loja real e política de retenção aplicada; reconciliar PRODUCT.md.
- [ ] Homologar banco real depois da configuração das credenciais de produção. Sandbox não existe e o usuário optou por produção.

## Resultado e limites

Relatório: `docs/qa/2026-11-08-producao.md`. Nenhuma venda ou repasse sintético persistiu. Sem mensagens, crons ou movimentação bancária disparados pelo teste. Sem mudança de código da aplicação ou necessidade de publicar nova imagem.