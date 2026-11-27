# Preparar o primeiro teste da API

Duração prevista de 1 min 40 s. Para quem mantém o ERP ou a integração da loja. Roteiro técnico para gravação quando a F6 disponibilizar documentação, chave de teste e endpoints homologados. As falas descrevem a preparação atual, com cartelas de texto.

| Tempo | Tela | Narração |
| --- | --- | --- |
| 0:00–0:20 | Cartela **Unidade de teste e cadastro fictício**. | Para integrar o ERP, comece com um cadastro fictício e uma unidade de teste. Assim, você consegue conferir o que a aplicação enviou e o resultado esperado para aquela unidade. |
| 0:20–0:44 | Cartela **Documentação, chave de teste, ambiente de testes**. | A API de importação está prevista na F6. Quando o ambiente de testes estiver disponível, consulte a documentação para identificar a URL e o formato dos campos. Guarde a chave de teste no servidor do integrador. |
| 0:44–1:10 | Mostre um diagrama com **ERP → Requisição → Ambiente de testes** e as etiquetas **Bearer** e **Idempotency-Key**. | O contrato previsto usa autenticação Bearer e uma chave de idempotência nos envios. Guarde essa segunda chave com cada operação. Se precisar repetir o mesmo envio, use a mesma chave para o sistema reconhecer a tentativa. |
| 1:10–1:40 | Cartela de conferência com **Cadastrar → Repetir → Conferir resultado**. | No primeiro teste homologado, envie um cadastro e confira em qual unidade ele entrou. Repita o envio com a mesma chave e verifique que apareceu uma só vez. Até a integração ficar disponível, a loja pode importar clientes pelo assistente CSV. |

A publicação do vídeo como tutorial de uso depende de validar a rota e a autenticação descritas na documentação da F6. Use resultados do ambiente homologado para a captura e mantenha as chaves fora da imagem.

Fontes de conferência [plano técnico F6](../PLANO-MESTRE-CODEX.md) e [Importar clientes](../../src/app/loja/clientes/importar/page.tsx).
