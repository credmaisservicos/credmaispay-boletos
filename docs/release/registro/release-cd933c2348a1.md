# Publicação cd933c2348a1 em 28/11/2026

Commit completo `cd933c2348a11ec6e931339f3f9a1735dd974611` registrado em `main` e na tag `release-cd933c2348a1`.

| Evidência | Valor |
| --- | --- |
| Versão anterior e base das migrations | `b63bb354fd055b0a2e26cdbbeb6ae297395515fc` |
| Base Linux compatível | `8d4af7012aa983a981d868d78f0db569acbec381` |
| SHA-256 do pacote do build local | `dea7da3d1529e96fda07f1cfb72f653515d58e94da4cae6b4c4fccae4590ed7e` |
| Imagem ativa nos dois ambientes | `sha256:6367d4bd221a2818533a67d196a779f39688a14ff28be846bf4330e82320042e` |
| Ativação em homologação | 09h56min22s, horário de Brasília |
| Ativação em produção | 10h00min29s, horário de Brasília |
| Migrations | Nenhuma. Os dois ambientes conservaram 210 recibos até a versão 497. |
| Imagem anterior conferida para reversão | `sha256:be19886c33cc5294b61fc0225ee2f5de22ed6cbece67e396ee4b14c09c775ed2` |
| SHA-256 do arquivo de reversão | `1ddffb7ee3c9ceddab27bfcdd994370cd6e71645255c661d60284c59f65390a9` |

## Validação

- A imagem publicada passou de 177 para 99 camadas, de 906.173.754 para 567.231.816 bytes. O verificador confirmou a revisão e a arquitetura da base e as camadas herdadas. A imagem final e a anterior apresentaram o mesmo conteúdo, permissões e links nas árvores de módulos Linux e documentos.
- O preparo a seco manteve o mesmo delta de migrations ao trocar a imagem de runtime. Os testes também recusaram revisões descendentes ou não relacionadas, mudanças nas entradas de dependências, no Dockerfile, na configuração de rastreamento, nos contratos e nos arquivos históricos de migration. O pacote foi criado localmente a partir do commit limpo.
- A sessão administrativa com MFA abriu os dois PDFs de minutas em homologação. Ambos retornaram HTTP 200 com os mesmos hashes do Git. O teste de navegador aprovou as 13 rotas e encontrou 125 paradas de teclado sem sobreposição com zoom nativo de 200%. As sessões, contas e unidade sintéticas foram desativadas.
- Lint, tipos, build e 1.779 de 1.779 testes Node passaram. O Git confirmou que migrations, suíte SQL e lockfile permanecem iguais aos do release anterior, que usa a prova de 251 de 251 arquivos SQL.
- Ambos os contêineres responderam `{"ready":true}`. Os agendadores foram retomados e o rollback foi conferido. Os painéis públicos responderam 503 de manutenção e a API sem credencial respondeu 401.

## Espaço no servidor

Foram arquivados 17 diretórios expandidos de releases anteriores e recuperados 1.018.122.240 bytes antes da troca. Os pacotes originais, os backups e os arquivos de reversão foram preservados. A partição ficou com 352 MB livres após a publicação. Os recibos ficaram em `inactive-build-contexts-archived.jsonl` e `prior-published-build-context-archived.jsonl`, no diretório `b63bb354fd05`.
