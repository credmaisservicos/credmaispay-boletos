# Publicação de bda88a54ab50

- Commit bda88a54ab50f2ed6ef12f10f1e3de532ed47d72 e tag release-bda88a54ab50 conferida no GitHub.
- Imagem sha256:cebd63cb482dea49dcaabb1324565ccc7c19a6562c56a16a96607bf82fc626f6. Base sha256:1251aefc5a31bea39eec9f80838bba85934d81bc369b40baea0f13d9f11d1521. Pacote com SHA-256 1eab7fd282af25cca7ad2158c06358b9206eabcad8c1bde0ee04c6685fb17738.
- Lint, tipos no build local, 1.733 testes Node e 243 arquivos SQL aprovados. A versão ampliou os indicadores de filas e a duração das rotinas. A sondagem externa verificou os painéis em manutenção e a recusa de acesso anônimo à API.
- A migration 202611270481 foi aplicada com backup e registrada como o 194º comprovante em cada banco. Os 194 hashes conferidos em staging coincidiram com o commit. Os 274 arquivos históricos sem recibo precisam de evidência por ambiente.
- Staging ativado em 27/11 às 23h57 de Brasília. A sessão sintética com segundo fator confirmou as contagens de lembretes, antecipações, webhooks Asaas, boletos e bureau. A prova passou de novo em 28/11 às 00h14, após a configuração do limite por IP no Auth.
- Produção ativada em 28/11 às 00h18 de Brasília e recebeu a mesma imagem. A prontidão interna passou nos dois ambientes. Os logins internos e o CSS devolveram 200. O agendamento foi retomado e os painéis públicos permaneceram em manutenção.
- SHA-256 do backup de produção f51edacf5645ec6edc8ad2751060b5979725701c741f515695453e941c683944. SHA-256 do backup de staging 2c384b849f6d6cd3ab538d5b79baec510a3d142f597869adc4c61b0e0dc967a3.
- A cópia de rollback com SHA-256 a8e3f9bcb6fc3b95f94033768cd9bdc2b999cc673f5c86f252a5c2e1d31b0f81 recarregou o digest da versão anterior e foi validada em staging e produção.
- A observação da versão anterior completou 31 verificações saudáveis em 30 minutos, sem erros do app ou webhooks pendentes. A observação desta versão começou em 28/11 às 00h20.
