# Publicação a75ea88cde56 · 28/11/2026

Fecha os itens ainda abertos da análise do Antigravity de 27/11. O código que ele deixou sem commit, no backup `backup/local-20261128`, não foi aplicado diretamente: as versões 0264 a 0266 já pertenciam a outras migrations. Cada item foi conferido no banco de produção e refeito sobre as definições atuais.

- Commit `a75ea88cde5664c9b1539194a3041dd0e0d7b9a3`, imagem `sha256:f3cb6610f842ce2ac6e133c42f980cbc356e066139c2bc090001a60b3b53fb66`, migration `202611280511_review_followups.sql`.
- Verificações locais: lint, tipos, 1.794/1.794 testes, build, `next start` com os cabeçalhos de `/cadastro-loja/<token>` e suíte SQL 260/260.
- Revisão independente: o primeiro desenho liberava a equipe da unidade para responsáveis vinculados, contrariando `private.assert_primary_unit_admin`. A liberação foi retirada. A tela passou a mostrar esses controles só ao responsável direto.
- VPS: `verify-candidate.sh`, backup e registro da migration em staging e produção, com o cron pausado. Produção às 22h21 UTC com `/api/ready` 200 e app `healthy`.
- Rollback: `crediario-boletos:rollback-pre-a75ea88cde56` e o backup `pre-a75ea88cde56-20261128T222049Z.sql.gz`.

Já resolvidos antes no `main`: nada consta e quitação, Pix Automático, cabeçalhos das demais rotas com token, ordem de validação dos convites da Rua, permissões antes do Storage, comprovante da Rua sem dados na URL e filtros do CSV. Decisões mantidas: `store_insights` segue `propostas_ler` mais visão da unidade (25/11), e mural e ranking continuam como estão até uma decisão de produto.
