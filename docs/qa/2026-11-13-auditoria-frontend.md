# Auditoria de frontend e fluxos (13/11/2026)

Commit publicado: `40db46e351b0fae81b76de875756350f6ff1ee68` (CI `43371895837`: SQL, lint, tipos, 457 testes Node e build aprovados). Sem migration e sem mudança de banco.

Deploy: artefato do mesmo commit (SHA-256 `1657d86946f6b084eff064910c7bf63aabbc8303af668f902ac37baf3cfff38c`, conferido na VPS), `docker compose up -d --no-build --no-deps app`, saudável, sem reinícios. Rollback: `crediario-boletos:rollback-frontend-40db46e`. Smoke pós-deploy 38/38.

## Itens

| # | Situação | Prova |
|---|----------|-------|
| 1 | Corrigido | Checklist do celular exige identidade, endereço, 3 extratos e holerite (`phoneChecklist`) |
| 2 | Corrigido | Troca de variação reaplica preço da variação ou do produto |
| 3 | Corrigido | `nextAnalysis` percorre A-B-C mesmo com reordenação da fila |
| 4 | Corrigido | Cards a aprovar paginados (`pageSlice`); o sétimo é alcançável |
| 5 | Corrigido | `termForUrl`: documento (CPF, CNPJ e CNPJ alfanumérico) nunca vira `q` legível; exceção só na demonstração fictícia |
| 6 | Corrigido | Cadastro devolve `values` no erro; campos reidratados |
| 7 | Corrigido | 503/429 mantêm o token em memória; falha do banco retorna 503, não "link inválido" |
| 8 | Corrigido | Troca de método desabilitada durante envio/verificação; falhas lançadas tratadas |
| 9 | Corrigido | Envio em segundo plano (JSON) preserva texto, compra, assunto e arquivo; limite de 10 MB checado no cliente |
| 10 | Corrigido | Convite some após dispensar até novo `beforeinstallprompt` |
| 11 | Corrigido | Input de arquivo deixa de ser `hidden`; foco visível no rótulo |
| 12 | Corrigido | Produto vinculado fora dos 200 primeiros é lido à parte (mesma loja, ativo). O simulador só passa valores, sem produto |
| 13 | Corrigido | 21 ou mais pedidos são recusados antes de salvar; contador e bloqueio no formulário |
| 14 | Corrigido | Respostas salvas e avisos externos contados à parte (`sem_aviso`) |
| 15 | Corrigido | Mensagem não promete recuperar dados; campos e arquivos permanecem na tela |
| 16 | Corrigido | Renda e valor inválidos voltam como erro com os valores digitados |
| 17 | Confirmado e corrigido | Next 16 real (prévia, Edge): texto e tipo de A permaneciam em B enquanto id e título mudavam. `key` por pedido e confirmação antes de descartar rascunho |

Regressões em `tests/frontend-audit-regressions.test.mjs`. Itens de servidor sem teste de página completa (4 e 12) têm testes dos helpers extraídos.

## Limites da QA

Atualização: as pendências abaixo (busca em 390 px, telas do cliente, upload QR e fila de antecipações) foram fechadas em `2026-11-13-pendencias-frontend.md`.

- Prévia fictícia, Edge headless isolado: 320, 390, 768, 720 (zoom 200% a partir de 1440) e 1440 em seis telas, sem rolagem horizontal da página (largura medida igual ao viewport). Telas do cliente e `/enviar/[token]` não têm prévia: validadas por testes, não visualmente.
- Na prévia, o campo de busca de clientes encolhe a zero em 390 px porque o formulário vira `method="get"` e uma regra mais específica troca o grid por flex; em produção o formulário usa Server Action. Não alterado.
- Nenhuma cobrança, repasse, aceite, mensagem ou e-mail real; nenhum SQL novo.
