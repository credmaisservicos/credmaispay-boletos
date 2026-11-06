# Navegação sob demanda

**Objetivo:** reduzir requisições antecipadas de detalhes e filtros sem prejudicar os atalhos principais do app.
**Base:** `03a0c0e1c4f6d10ae2fc2e3ed9290c901c8b13d9`.
**Arquitetura:** manter Link padrão na navegação principal e ações prioritárias. Links secundários habilitam o prefetch nativo somente quando recebem foco, hover ou toque. Cliques continuam usando o roteador Next. Sem cache próprio.
**Stack:** Next 16.4.3, React 19, TypeScript.

## Restrições

- Preservar tema claro, cores, estilos, conteúdo, autenticação e regras financeiras.
- Sem dependências novas ou banco. Não acrescentar nem executar testes automatizados nesta rodada; conferir no navegador, lint, tipos e build.
- `prefetch={false}` desliga antecipação de viewport e hover neste App Router; restaurar `null` somente após interação.

## Execução

- [x] Capturar abertura de cliente, loja e solicitações no build atual com navegador isolado e configurações iguais.
- [x] Criar `src/components/intent-link.tsx` reutilizando Link e preservando callbacks/atributos, incluindo acessibilidade e navegação com teclado.
- [x] Aplicar a detalhes e filtros do cliente e da loja, mantendo antecipação da navegação principal e dos botões Nova solicitação/Simular.
- [x] Comparar requisições antecipadas e abrir um detalhe não antecipado; conferir foco, toque, voltar/avançar, console e tema.
- [x] Lint, tipos, build e revisão independente antes da integração.
- Publicação previamente autorizada: CI do commit exato, integridade conferida, rollback e serviço saudável.

## Revisão

Link secundário deve continuar sendo uma âncora normal sem JavaScript. Foco e toque devem habilitar o prefetch. A navegação principal deve manter o comportamento atual. Nenhum dado de pagamento é cacheado por este componente. Uma lista longa não deve disparar leituras de todos os detalhes ao rolar.
