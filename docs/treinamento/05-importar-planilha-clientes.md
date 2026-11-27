# Importar clientes de uma planilha

Duração prevista de 1 min 40 s. Para responsáveis e equipe com permissão para importar. Prepare um CSV fictício com um cadastro correto e um cadastro com erro.

| Tempo | Tela | Narração |
| --- | --- | --- |
| 0:00–0:20 | Em **Clientes**, abra **Importar clientes** e mostre **Baixar modelo CSV**. | Para aproveitar os cadastros que já tem, abra **Clientes** e toque em **Importar clientes**. Baixe o modelo CSV para começar com os cabeçalhos certos. |
| 0:20–0:45 | Abra a planilha e aponte as colunas. Depois selecione o CSV no painel. | Preencha nome, CPF e telefone. E-mail e nascimento são opcionais. Salve como CSV e escolha o arquivo. Cada arquivo comporta até quinhentos cadastros. |
| 0:45–1:13 | Ative **Somente linhas com problema** e corrija o exemplo na planilha. Selecione de novo. | A prévia aponta o que precisa de correção. Abra **Somente linhas com problema**, ajuste o arquivo e carregue de novo. Quando a lista estiver pronta, toque em **Importar planilha**. |
| 1:13–1:40 | Mostre o resultado e abra **Ver clientes** em ambiente de teste. | Veja quantos cadastros entraram, quantos já estavam na loja e quais deram erro. O sistema ignora CPFs já cadastrados na unidade. Toque em **Ver clientes** para conferir a lista. |

Este vídeo cobre a importação de clientes por CSV. A gravação da importação de produtos e de outros formatos fica para a entrega da F6.

Fontes de conferência [Importar clientes](../../src/app/loja/clientes/importar/page.tsx) e [assistente CSV](../../src/app/loja/clientes/importar/customer-import.tsx).
