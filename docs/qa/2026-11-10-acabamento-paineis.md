# Acabamento dos formulários dos painéis

## Direção e escopo

Continuação da identidade aprovada em `identidade-mono.html`, conforme
`docs/superpowers/plans/2026-11-10-redesign-continuacao.md`.

| Decisão | Referência | Aplicação |
| --- | --- | --- |
| Preservar branco, preto e divisórias | Mockup aprovado | Sem nova identidade ou cartões |
| Rótulo acima do campo | Padrão `.form-field` existente e guia de formulários do Refero | Corrigir rótulos implícitos em `.decision-form` |
| Mesma largura para campos e notas | Escala existente em `mono.css` | Máximo de 640 px, limitado pelo espaço disponível |
| Preservar controles de seleção | Formulários existentes | Checkbox, radio e campos ocultos fora do seletor de rótulos |

## Plano

- [x] Reproduzir o problema observado em Prospecção: rótulos laterais e textarea estreito.
- [x] Corrigir apenas a camada visual compartilhada em `src/styles/mono.css`.
- [x] Conferir 1440, 390 e 320 px; temas claro, escuro e alto contraste; amostra da loja.
- [x] Executar lint, tipos, testes e build.

A publicação segue `AGENTS.md`: artefato do mesmo commit, rollback e saúde.
O resultado da publicação é informado no relatório final da sessão.

## Resultado das verificações

- Nove combinações de largura e tema: rótulos acima dos campos, bordas esquerdas
  e larguras iguais, sem rolagem horizontal.
- Páginas reais da prévia: Equipe e Clientes da loja e Prospecção do operador,
  em 1440 e 390 px no tema escuro; sem rolagem horizontal.
- Foco visível no campo de e-mail de convite da equipe.
- `pnpm.cmd lint`, `pnpm.cmd typecheck` e `pnpm.cmd build`: código de saída 0.
- `pnpm.cmd test`: 221 testes passaram, nenhuma falha.
- Testes visuais temporários ficam no diretório de scratch da sessão; não há
  nova dependência ou teste permanente que replique as regras de CSS.

## Limite da prévia

A prévia local não implementa `operator_team`, portanto não exibe o formulário
de Prospecção. A conferência desse formulário usa uma fixture DOM local com a
mesma estrutura de rótulos e campos, sem Server Actions ou gravações. Isso
valida a apresentação, sem homologar cadastro ou permissões.
