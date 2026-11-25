# Auditoria de desempenho

## Achados e impacto

- **P1 · Limites aplicados antes de filtros e ordenações de negócio.** Loja limita o conjunto a 5.000 solicitações e operador a 3.000, depois filtra e pagina em JavaScript. Isso limita a correção do resultado para históricos maiores e aumenta custo antes da primeira página. O loader usa lotes sequenciais de até 1.000. A loja hidrata vendas e contratos pela página na maioria dos filtros e consulta o conjunto maior em Contrato pendente. [Loja](../../src/app/loja/solicitacoes/page.tsx#L63) · [Operador](../../src/app/operador/solicitacoes/page.tsx#L30) · [Lotes](../../src/lib/queries/batch.ts#L29).
- **P1 · Funil e exportações dependem da semântica da população.** Definir primeiro qual registro entra em cada lista/contagem. Mover filtro e ordenação estável ao banco, com corte de página após RLS, e carregar detalhes apenas dos IDs visíveis. Verificar que erro e zero têm apresentações diferentes. A fila já oferece RPC paginado. [Fila](../../src/app/operador/fila/page.tsx#L62).
- **P2 · Cache e tempo real exigem continuidade por unidade.** Há `staleTimes.dynamic: 30` no cache do cliente, memoização de contexto por requisição e refresh por eventos. Conferir troca de unidade, duas abas, reconexão e ações que alteram estado. A documentação prevê atualização tardia por refresh em alguns vínculos extras. [Configuração](../../next.config.ts#L49) · [Contexto](../../src/lib/store/context.ts#L7) · [Unidades](../multiple-units.md#L57).
- **P2 · Fonte depende da rede ao compilar.** `next/font/google` empacota a fonte para o navegador. A dependência externa está no build novo. Existem um arquivo Manrope local e licença no disco, ambos ainda fora do índice. Validar origem, cobertura de caracteres e peso antes de reaproveitar. [Layout](../../src/app/layout.tsx#L2) · [Documentação do Next.js](https://github.com/vercel/next.js/blob/v16.4.5/docs/01-app/03-api-reference/02-components/font.mdx).

## Medição posterior

Instrumentar as duas listas de solicitações em ambiente isolado com 10 mil registros sintéticos e mais de uma unidade, com busca prefixo/telefone/protocolo/nome de loja, filtros de data, estados derivados e desempate por ID. Registrar página, contagens, quantidade de consultas, linhas retornadas, p50/p95 de consulta, TTFB e erros. Medir UI em uma navegação quente e fria numa build de produção, além de CPU, fila e concorrência para crons. Usar o resultado de referência para pactuar orçamento de desempenho.

Os tempos colhidos na prévia incluem compilação, hardware local e fixtures. Desempenho real, carga e escalabilidade permanecem sem nota de homologação. [Supabase, filtros e ordenação](https://github.com/supabase/supabase/blob/master/apps/docs/content/guides/api/sql-to-api.mdx).
