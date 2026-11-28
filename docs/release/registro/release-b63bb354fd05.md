# Publicação b63bb354fd05 em 28/11/2026

Commit completo `b63bb354fd055b0a2e26cdbbeb6ae297395515fc` registrado em `main` e na tag `release-b63bb354fd05`.

| Evidência | Valor |
| --- | --- |
| Versão anterior | `dfb8cfd10136f1ef13f59c67b531a2901c3afe82` |
| SHA-256 do pacote do build local | `44510bc5be2d37068e93b8116e889f8d4f48ee1c5b0e4d461808271ae09d1dc2` |
| Imagem ativa nos dois ambientes | `sha256:be19886c33cc5294b61fc0225ee2f5de22ed6cbece67e396ee4b14c09c775ed2` |
| Ativação em homologação | 09h43min33s, horário de Brasília |
| Ativação em produção | 09h44min58s, horário de Brasília |
| Migrations | Nenhuma. Os dois ambientes conservaram 210 recibos até a versão 497. |
| Imagem anterior conferida para reversão | `sha256:6d5307f70b605f817dfc804ba9507190ea86c24a785f08e7e4062cacd1c458a9` |
| SHA-256 do arquivo de reversão | `0fcdd156b34f8247df8c1c7384e8d6ec4cc008e5b41d28ccba83f3225ae86e51` |

## Validação

- As barras fixas de Loja, Operador e Cliente agora reservam espaço na rolagem. Em Chromium com zoom nativo a 200%, as 13 rotas verificadas em homologação mantiveram título visível e largura sem transbordamento. Nas 125 paradas de teclado da amostra, nenhuma teve obstrução no centro. O campo nativo de mês ficou visível e requer verificação manual do indicador de foco. As sessões, contas e unidade sintéticas foram desativadas. [Relatório de acessibilidade](../../qa/acessibilidade-paineis.md)
- Lint, tipos, build e 1.779 de 1.779 testes Node passaram no commit publicado. O Git confirmou que os arquivos da suíte SQL, as migrations e o lockfile coincidem com o release anterior, que aprovou 251 de 251 arquivos SQL.
- Os backups de banco foram gerados e conferidos nos dois ambientes. A imagem anterior permanece disponível na tag de reversão e seu arquivo passou na verificação SHA-256. Os agendadores voltaram após a troca.
- Os dois contêineres do aplicativo estavam saudáveis e responderam `{"ready":true}` internamente. Os painéis públicos devolveram 503 de manutenção e a API sem credencial devolveu 401.

## Espaço no servidor

Antes do preparo da imagem, foram arquivados 13 diretórios expandidos de releases anteriores. A conferência incluiu conteúdo, permissões e metadados. Os pacotes originais e os arquivos de reversão foram preservados. Os 777.666.560 bytes recuperados foram registrados em `older-build-contexts-archived.jsonl`. Após a publicação e a verificação da reversão, a partição tinha 562 MB livres.
