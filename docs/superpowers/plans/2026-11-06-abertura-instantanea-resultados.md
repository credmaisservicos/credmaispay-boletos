# Abertura e navegação: resultado da revisão aprofundada

Base: `2b35dc54a0bf8e4c03f7923c0a8fd06d22f42414`. Tema claro, cores, conteúdo, segurança e regras financeiras preservados.

## Melhorias aplicadas

- Detalhe da solicitação: até 13 ondas de consultas após a aplicação válida viraram três grupos, respeitando as dependências aplicação, venda e acordo. O conjunto de consultas, filtros, guardas e valores padrão permanece.
- Nova solicitação: catálogo e configuração começam juntos após autorização, em paralelo ao preenchimento inicial. As informações de complemento também são lidas em paralelo quando independentes.
- Relatórios, desempenho, produtos e fichas: removida uma onda sequencial em cada fluxo. A contagem de fotos das fichas usa Map/Set, preservando slots únicos com custo linear.
- Login e segurança do cliente: biblioteca de biometria carregada ao usar o recurso, em paralelo às opções da autenticação. Protocolo, suporte, endpoints e tratamento de erro permanecem.
- Avisos: visão geral e avisos com token próprio validado são consultados em paralelo. Sem cache persistente.
- Bibliotecas do cliente Supabase importadas no efeito ou na interação que precisa delas, usando a fábrica existente. Realtime começa no primeiro efeito, sem espera por idle; upload mantém os guardas após cada import assíncrono.
- Busca global e central de notificações usam navegação Next. A central foi aberta no navegador sem novo documento.
- Alterações rápidas da ficha compartilham uma atualização por quadro. No cenário local com 25 alterações antes do próximo quadro, as gravações de rascunho caíram de 25 para uma, mantendo o último valor. Não foi adicionado debounce de persistência.
- Notas informativas e assinatura opcional chegam por Suspense; formulário e dados principais não aguardam essas consultas adicionais. Autenticação e dados financeiros continuam obrigatórios.

## Verificação

- Lint integrado, tipos e build local passaram. O CI valida novamente o commit final antes da implantação.
- Cenários de navegador com dados fictícios, 390 × 844, DPR 2, CPU 4 vezes mais lenta, latência de 80 ms e cache limpo: cliente, login, loja, formulário e central sem exceções JavaScript ou overflow horizontal; tema claro preservado.
- Rascunho manteve `Cliente de demonstracao 24` após a sequência rápida. Essa medição confirma a redução de gravações, sem provar uma redução percentual no tempo total de digitação.
- A central de notificações navegou com um único documento na sessão; não reinicializou a página inteira.
- Revisão independente sem achados abertos nos arquivos mantidos. O experimento de barra de navegação foi removido porque a medição não confirmou benefício suficiente; a implementação existente foi preservada.
- Nenhum teste automatizado acrescentado ou executado, nenhuma dependência nova, migration ou alteração de pacote Android.
- Entrada pública da loja medida em aproximadamente 141 ms; arquivo JavaScript público com gzip, cache imutável de um ano e HIT no Cloudflare. Esses recursos já estavam ativos e não foram alterados.

## Limites

As ondas de consultas são dependências no código, não ganho de milissegundos medido no banco real. Os tempos de pintura variaram entre amostras e não sustentam percentual geral. Não foi medido aparelho físico ou fluxo financeiro real; os cenários usam demonstração sem operações financeiras.

O overview autenticado do cliente, a base de até 5.000 solicitações e os serviços externos continuam exigindo trabalho real. Rede, segurança e confirmação de pagamentos impedem garantir latência zero. Mudanças de paginação ou banco exigem preservar contagens, expiração, contratos e busca; nenhuma semântica foi reduzida para aparentar velocidade.

Publicação pelo artefato exato do CI, com integridade, rollback e saúde registrados no recibo da release.
