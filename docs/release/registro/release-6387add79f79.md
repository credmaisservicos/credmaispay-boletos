# Publicação 6387add79f79 em 28/11/2026

Commit completo `6387add79f794b8d5b3eb92f1890c42dcc6581f4` registrado em `main` e na tag `release-6387add79f79`.

| Evidência | Valor |
| --- | --- |
| Versão anterior e base das migrations | `cd933c2348a11ec6e931339f3f9a1735dd974611` |
| Base Linux compatível | `8d4af7012aa983a981d868d78f0db569acbec381` |
| SHA-256 do pacote do build local | `4b30849cd9979c9c1b329ed7cf0c903627d580c0c53ad9d1221242389da45ada` |
| Imagem ativa nos dois ambientes | `sha256:890fc51f38f2807f835ba6cefa71f117495465b70ac254cfe932594ddd8c2aab` |
| Ativação em homologação | 10h17min49s, horário de Brasília |
| Ativação em produção | 10h19min37s, horário de Brasília |
| Migrations | Nenhuma. Os dois bancos mantiveram 210 recibos até a versão 497. |
| Imagem anterior conferida para reversão | `sha256:6367d4bd221a2818533a67d196a779f39688a14ff28be846bf4330e82320042e` |
| SHA-256 do arquivo de reversão | `ab5281209ccf2275c0c086c5c910ecb88583b95001e4774f96ddea8e97df2c6b` |

## Validação

- A matriz na versão anterior executou 195 cenários. Encontrou problemas de rolagem em 15 cenários de Saúde, contraste insuficiente no título do cartão de prioridade do Cliente no tema claro e filtros menores que 44 px no Painel gerencial. As correções foram verificadas nas três rotas, cinco larguras e três temas. Os 45 cenários da nova imagem ficaram sem violações automáticas, transbordamento horizontal ou alvos abaixo de 44 px na seleção medida.
- Em seis cenários a 360 e 1.280 px, o histórico com 30 falhas recebeu foco visível e rolou com Page Down. Os mesmos cenários conferiram a região com as divergências do Asaas e a entrada por Tab no histórico por hora aberto por Enter. As contas sintéticas, a unidade e as sessões foram desativadas. [Relatório da prova](../../qa/acessibilidade-paineis.md)
- Lint, tipos, build e 1.779 de 1.779 testes Node passaram. O Git confirmou que migrations, suíte SQL e lockfile permanecem iguais. A última prova SQL destes arquivos passou em 251 de 251.
- A imagem de publicação passou na verificação isolada e preservou os mesmos módulos e documentos do runtime publicado. Os backups foram feitos e conferidos nos dois ambientes e a mesma imagem de reversão foi verificada. Os agendadores foram retomados.
- Os dois contêineres estavam saudáveis e responderam internamente `{"ready":true}`. Os painéis públicos permaneceram em manutenção com HTTP 503. A API sem credencial respondeu HTTP 401.

## Espaço no servidor

Foram arquivados cinco diretórios de builds antigos de homologação. O conteúdo e os metadados foram verificados antes da remoção das expansões. Os recibos ficaram em `archived-historical-builds-20261128.jsonl` e `archived-historical-dependencies-20261128.jsonl`, sob `/opt/crediario-staging`. Foram recuperados 1.030.348.800 bytes. Depois da publicação e da conferência da reversão, a partição tinha 480 MB livres.
