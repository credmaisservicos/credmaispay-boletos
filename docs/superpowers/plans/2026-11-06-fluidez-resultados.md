# Fluidez: implementação e evidências

Data: 2026-11-06. Base: `53a586164ae116e581b65188d01a138786378fc2`.

## Alterações

- Navegação da loja/operador não aguarda contadores. Aviso de mensalidade também chega separadamente; guardas de acesso permanecem.
- Cliente não aguarda indicador de avisos nem extras da página inicial para mostrar o pagamento. Leituras repetidas de avisos são deduplicadas apenas dentro da requisição; segurança inicia leituras independentes juntas.
- Histórico filtra dados já carregados, atualizando a URL sem nova navegação de servidor.
- Solicitações hidratam vendas/contratos da página visível, até 50, quando o filtro permite. O filtro de contratos preserva a leitura de todos os candidatos para manter os totais.
- Vendedor não faz as duas consultas de repasses que seu perfil não exibe.
- Eventos realtime são agrupados. Atualizações periódicas pausam com tela oculta/offline, retomam ao voltar e aguardam conclusão antes do próximo ciclo. Pix compartilha um ciclo pela função de refresh do roteador.
- QR do navegador usa importação dinâmica. O logo solicita resolução compatível com seu tamanho de exibição.
- Upload mantém documentos já aceitos, inclusive os recebidos antes da expiração enquanto a tela estava oculta. Recupera a sessão anterior antes de renovar o link.

Nenhuma alteração de cores, CSS, tema padrão, dependências, banco ou regras financeiras.

## Medição local

Build de produção, dados fictícios, Chrome isolado, viewport 390 × 844, DPR 2, CPU reduzida 4 vezes, latência simulada de 80 ms e download de 512.000 bytes/s. Cache HTTP limpo e service worker ignorado em cada medição. Fixtures usam cookies exclusivos do navegador isolado.

| Medida | Antes | Depois |
| --- | ---: | ---: |
| Logo baixado na loja | 80.209 bytes | 9.914 bytes |
| JavaScript transferido na abertura do formulário da loja | 267.676 bytes | 259.008 bytes |
| JavaScript transferido no cenário de histórico | 172.216 bytes | 163.862 bytes |
| Navegações RSC ao selecionar últimos 90 dias no histórico | 1 | 0 |

As cinco capturas posteriores não apresentaram exceções de JavaScript ou overflow horizontal; o tema permaneceu claro. Inspeção visual da home do cliente e da loja confirmou a aparência preservada.

Os tempos de pintura e a navegação entre Início e Compras oscilaram nas amostras locais e não demonstram ganho estável. A demonstração não executa as consultas autenticadas removidas do caminho crítico: não permite estimar o ganho de abertura no celular real. Nenhum percentual de aceleração geral é alegado.

As capturas foram feitas antes dos dois ajustes finais da revisão (identidade compartilhada do Pix e recuperação de upload expirado); esses ajustes não mudam o logo nem o filtro medidos. O pipeline validará o build do commit final antes da publicação.

## Verificações e revisão

- Lint integrado e typecheck passaram. Build local de produção passou.
- Navegador confirmou filtro em 90 dias, sincronização de URL e select, preservação de scroll e voltar/avançar entre filtros, sem navegação RSC adicional.
- Implementadores registraram verificações focadas de filtros, concorrência, acesso e streaming; os resultados detalhados ficam no relatório local da sessão.
- Revisão independente encontrou dois defeitos, ambos corrigidos e revistos: chave de agrupamento do Pix precisava usar `router.refresh`, porque este Next cria wrappers diferentes de `useRouter`; upload precisava recuperar fotos aceitas antes da expiração ao retornar à tela.
- Sem achados abertos na revisão final. Autenticação, MFA, RLS, totais e filtros foram preservados.

## Limites restantes

A lista base de solicitações ainda pode carregar até 5.000 registros. O overview autenticado do cliente continua necessário para o shell; payload e atualização de atividade da sessão no banco não foram alterados. Esses pontos exigem medição autenticada específica antes de mudar consultas ou schema.

## Publicação

Usar a imagem gerada pelo GitHub Actions do commit final, conferir integridade do artefato e identidade da imagem, manter rollback e confirmar saúde do serviço e entradas públicas. O recibo de implantação registra o SHA, a imagem e as respostas HTTP efetivamente publicadas.
