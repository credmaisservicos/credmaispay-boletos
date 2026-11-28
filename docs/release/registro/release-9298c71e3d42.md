# Publicação de 9298c71e3d42

## Implementação auditada

O registro inicial atribui a Claude Code a implementação da rodada de auditoria, incluindo fila paginada, recuperação de cobrança, segurança e telas operacionais. Os commits 3e1e6893 e df0f6ead, com coautoria Claude, continham correções de Estoque fora da linha publicada. A retomada adaptou esse trabalho aos papéis atuais, conferiu a fronteira por unidade, corrigiu a distinção entre o lote cheio e um resultado incompleto e manteve o envio nativo do formulário. Uma revisão independente conferiu os riscos dessa adaptação. [Inventário de tarefas](../../prompts-entrega/STATUS.md)

## Validação

- Lint, build com verificação de tipos e 1.754 testes Node passaram. As migrations e os fixtures SQL conferem byte a byte com e2199a2b6350, que passou nos 247 arquivos sobre 473 migrations.
- Em homologação, a imagem foi ativada às 02h09 de Brasília. A sessão da loja com segundo fator confirmou 501 produtos, a variante de um produto ativo e a ausência da variante de um produto desativado no lançamento.
- O formulário foi enviado sem JavaScript. Quantidade zero preservou os campos. O lançamento válido gravou um movimento, preservou os filtros e manteve a observação fora da URL. Uma primeira prova confirmou que o banco permite saldo negativo. Os dois registros foram de lojas sintéticas que tiveram os acessos desativados e as sessões revogadas.
- Em oito navegações de entrada, recuperação e cadastro no Edge em homologação, a política com nonce em modo de relatório chegou ao navegador e registrou zero violações. A cobertura de páginas de erro e o período completo de observação seguem em aberto.
- A análise de IA em produção registrou dez rodadas entre 02h08 e 02h17 de Brasília. Todas tinham fila vazia e zero falhas, com duração de 149 a 541 ms. O volume normal de operação após a manutenção ainda precisa ser medido.

## Produção

- A imagem `sha256:fc5602ec22d0e02b651019d47a961c0aab207ddfd336de8dad7b83bb43ee52d3` foi ativada às 02h27 de Brasília, a partir do commit `9298c71e3d422d318eb031846dbc923db24bcf80`. O pacote local tem SHA-256 `6994c2c9c594622c545c85189580f83b9c98c3ed818022f25d5b716a51239589`. O commit, a tag `release-9298c71e3d42` e o digest ativo foram conferidos.
- A observação anterior encerrou com 31 checagens saudáveis e sem erros do aplicativo ou webhooks Asaas pendentes e atrasados. A prontidão interna foi confirmada nos dois ambientes da nova imagem e uma nova observação começou às 02h28.
- Produção e homologação têm 199 comprovantes de migrations cada, até a 486. A publicação não exigiu migration.
- Backups validados por SHA-256. Produção `e584d606950177215aa76c3d76314c3579bf66f0f638985a5627eb1e5dc04dfb`. Homologação `cdc61c0e9626c2a9e18fb975ed4de0d2dab30e33679fe5a820f8692388d57a26`.
- A cópia de rollback `2f3df5f45465d10466c4a717fdb2bcc96719ebf1200b21bbc56bbfd2fbba4b58` recarregou a imagem de e2199a2b6350. Os dois logins públicos de produção continuam em manutenção HTTP 503. A API recusou visitantes anônimos com HTTP 401.

Em 28/11, `pnpm.cmd audit --prod` identificou um aviso moderado em `uuid@8.3.2`, transitivo do ExcelJS. O caminho encontrado no ExcelJS usa v4 com retorno em string, fora das APIs afetadas pelo aviso. A atualização da dependência transitiva continua no inventário. [Aviso do mantenedor](https://github.com/uuidjs/uuid/security/advisories/GHSA-w5hq-g745-h8pq)

## Pendências operacionais

- Contratos e piloto. Confirmar a entidade credora, os poderes, as condições de cada unidade e registrar o aval de dois administradores autorizados. A política de privacidade e os dados públicos da entidade dependem da conferência dos responsáveis.
- Asaas. A produção informou `bankAccountInfo=PENDING`. O sandbox confirmou o cancelamento do Pix conjunto e devolveu HTTP 400 ao app para o QR. Estorno, repasse concluído e movimentação real controlada continuam dependentes da conta e dos responsáveis financeiros.
- Identidade e distribuição. Aparelhos físicos e um participante autorizado são necessários para câmera e aceite. Os pacotes Android e o MSIX estão preparados para a etapa de assinatura. As impressões de assinatura por app precisam alimentar os vínculos do Android antes da instalação e da distribuição. [Pacotes de homologação](../../qa/pacotes-apps-2026-11-28.md)
- Operação. Aprovar destino e chave do backup externo, destino do monitoramento permanente e o escopo do WAF. O relatório externo de segurança, a verificação do CSP além da amostra e a matriz completa de jornadas continuam no inventário. [Inventário de tarefas](../../prompts-entrega/STATUS.md)
