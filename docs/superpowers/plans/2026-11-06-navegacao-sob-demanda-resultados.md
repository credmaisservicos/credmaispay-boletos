# Navegação sob demanda: resultados

Base: `03a0c0e1c4f6d10ae2fc2e3ed9290c901c8b13d9`.

## Mudança

Detalhes de compras, registros da loja, períodos e filtros secundários deixam de antecipar requisições somente por aparecerem na tela. `IntentLink` restaura o prefetch nativo do Next após hover, foco ou toque. Mantém âncora, atributos, callbacks e roteador, sem cache próprio.

A navegação principal, o pagamento prioritário, Nova solicitação e Simular mantêm o Link padrão. Os chips de status da loja e cartões de ações prioritárias também mantêm sua antecipação; por isso a redução nessa área é parcial.

## Medição

Build de produção local, dados fictícios, Chrome isolado, viewport 390 × 844, DPR 2, CPU 4 vezes mais lenta, latência simulada de 80 ms e download de 512.000 bytes/s. Cache HTTP limpo e service worker ignorado. Contagem no mesmo intervalo após carregar cada página, sem interação.

| Página | Requisições antecipadas antes | Depois |
| --- | ---: | ---: |
| Início do cliente | 22 | 10 |
| Início da loja | 18 | 16 |
| Solicitações da loja | 22 | 17 |

Na home do cliente, os bytes dessas requisições caíram de 20.728 para 9.940. O componente acrescentou cerca de 1 KB ao JavaScript transferido nessa página (157.467 para 158.463 bytes).

Os tempos de pintura variaram e não sustentam um percentual de aceleração geral. A demonstração não mede consultas autenticadas reais. O ganho comprovado é menor trabalho especulativo, especialmente ao abrir a home ou rolar listas de detalhes.

## Conferências

- Foco com documento ativo e toque habilitaram requisições para os respectivos detalhes, ausentes na carga inicial.
- Clique em compra ainda não antecipada abriu o detalhe correto em aproximadamente 583 ms no cenário simulado, sem exceção JavaScript. Não há comparação equivalente que prove redução desse tempo.
- As páginas medidas mantiveram tema claro e não apresentaram overflow horizontal ou exceções JavaScript.
- Lint, tipos e build local passaram. Nenhum teste automatizado foi acrescentado ou executado; somente o mock de importação do teste de histórico existente foi atualizado para preservar sua compatibilidade.
- Revisão independente sem achados bloqueadores. Nenhuma alteração em cores, estilos, conteúdo, banco, dependências ou autenticação.

## Limite

Um detalhe frio pode esperar pela primeira requisição ao ser escolhido. A antecipação por foco/hover/toque reduz essa espera quando há tempo; os caminhos principais continuam preparados pelo comportamento nativo do Next. Medir no aparelho físico antes de afirmar ganho de abertura.

Publicar somente o artefato do CI do commit final, com integridade, identidade da imagem, rollback e saúde registrados no recibo da implantação.
