# Abertura e navegação: revisão aprofundada

**Objetivo:** reduzir o caminho de espera das telas e o trabalho inicial nos apps do cliente e da loja.
**Base:** `2b35dc54a0bf8e4c03f7923c0a8fd06d22f42414`.
**Stack:** Next 16.4.3, React 19, Supabase, TypeScript.
**Execução:** investigação por domínio, implementação pequena, revisão independente e integração pelo coordenador. Skills de investigação, Ponytail, React e execução de plano aplicadas.

## Restrições

- Cores, tema claro, conteúdo, permissões, MFA, validações e valores financeiros preservados.
- Sem dependência nova, cache persistente de saldos, banco ou pacote nativo.
- Não acrescentar nem executar testes automatizados; usar inspeção, medições de navegador, lint, tipos, build e revisão.
- Autenticação continua obrigatória antes de conteúdo privado. Não mascarar espera com saldo fictício.

## Escopo e verificações

- [x] Comparar produção local antes/depois: cliente, login, loja e formulário, com dados fictícios e mesmo navegador/rede/CPU.
- [x] Loja: reduzir ondas de consultas independentes no detalhe, nova solicitação, relatórios, desempenho, produtos e fichas; preservar conjunto de consultas e dependências reais.
- [x] Cliente: biometria carregada no uso, sem alterar seu protocolo; avisos consultados em paralelo à visão geral com token próprio validado.
- [x] Compartilhado: retirar SDK da dependência síncrona da barra, preservar inscrição imediata e cleanup; busca e central usam navegação Next.
- [x] Formulário: agrupar atualização de revisão/rascunho na mesma animação, sem acrescentar atraso de gravação nem mudar validação.
- [x] Stream de indicadores opcionais da solicitação, sem atrasar formulário/dados principais; nunca mostrar pagamento/saldo simulado.
- [x] Lint, tipos, build, revisão e conferências de navegação, scroll, conteúdo e tema.
- Publicação já autorizada: CI do commit exato, integridade do artefato, rollback, saúde e HTTP das entradas públicas.

## Limites identificados

O overview autenticado e as guardas de acesso continuam necessários. A listagem de solicitações ainda limita a leitura base a 5.000; paginação no servidor exige preservar contagens, contratos, expiração e busca. Não substituir essa semântica por uma otimização sem evidência. Rede, aparelho e processamento externo impedem garantir latência zero.
