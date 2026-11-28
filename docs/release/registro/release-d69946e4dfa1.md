# Publicação d69946e4dfa1 em 28/11/2026

O commit `d69946e4dfa1b3a4123d4874917bf7c26d24c6a1` está em `main` e na tag `release-d69946e4dfa1`. A mesma imagem está ativa em homologação e produção.

| Evidência | Valor |
| --- | --- |
| Versão anterior | `b5572c35e7d45cb88a0be52dd94986a4151caaab` |
| Base Linux | `8d4af7012aa983a981d868d78f0db569acbec381` |
| Origem do pacote da aplicação | `1ef4622877f3271dd4ef2c5220e9995611c65741` |
| SHA-256 do pacote da aplicação | `8d97c4061fd863dd09ec508c87acdb3ca46e5be7fe590b1cfc6f0928971f31bd` |
| Imagem ativa | `sha256:544d5d2026610a8b95797c05e8b85a6dd654488e6f4ca008b8b2d4e1f1369af9` |
| Ativação em homologação | 11h51min39s de Brasília |
| Ativação em produção | 12h02min42s de Brasília |
| SHA-256 da migration `202611280500_restrict_customer_request_columns.sql` | `5bb9499fb5195b9cdc73af44e5ffafb06af98cc7ee1b258a271353ae2279899a` |
| Imagem de reversão verificada | `sha256:8593f5292c65cc4c042c15bf1a4cf488b14bfecbbb84b7f6d1e9e434965aa3da` |
| SHA-256 do arquivo de reversão | `5eed5d91539873e87a23581c21ed01b9ca78ad4aaedb6819af9125c12330cf5e` |

## Validação

- A migration retirou acesso direto ao CPF de pedidos e anexos e às chaves privadas de anexos. Os operadores conservaram os metadados de operação. A consulta anterior passou a usar a mesma projeção da caixa atual. A resposta entrega os dados de contato necessários à notificação.
- A suíte inicial encontrou um teste de tarefas que lia a linha inteira com o papel Financeiro. As operações mantiveram aquele papel. A comparação integral foi movida para o contexto privilegiado do fixture e confirmou que o pedido ficou intacto. O teste corrigido passou no PostgreSQL de homologação.
- A alteração final do Git afetou apenas esse teste SQL. A nova imagem reutilizou o pacote conferido, preservou os hashes das camadas e a configuração de execução e recebeu o rótulo do commit final. Passaram lint, tipos, 1.781 testes Node e 254 arquivos SQL após 487 migrations. A imagem final passou na verificação isolada.
- No navegador com MFA, Financeiro, Análise e Administração abriram o Atendimento, os contatos e a ficha correspondente. Os anexos antigos foram servidos pela rota auditada e os novos abriram pelo link assinado. A mesma caixa e o anexo antigo passaram em um contêiner temporário da imagem anterior, usando a inicialização do staging e o banco atualizado. A rotina confirmou a retirada dos objetos sintéticos e o encerramento das sessões.
- Os dois bancos apresentam os mesmos 213 recibos de hash, verificados contra o Git. Os dois ambientes estão saudáveis e os agendadores foram retomados. Os painéis públicos responderam manutenção HTTP 503 e a API anônima respondeu HTTP 401. Os backups prévios e o arquivo de reversão foram conferidos.
- A leitura de dados dos cadastros legados de clientes, propostas e contratos continua em revisão. Na conferência final, a partição tinha 383 MiB livres. [Prova de reconstrução de imagens compartilhadas](release-b5572c35e7d4.md#espaço-no-servidor)
