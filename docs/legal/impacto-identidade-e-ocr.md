# Relatório técnico de impacto de identidade e OCR

Minuta de 27/11/2026 para conferência pelo controlador. Cobre a leitura de documentos de crédito e a verificação de identidade. A empresa indicada para os contratos é a CREDMAIS SECURITIZADORA DE CREDITO S/A, CNPJ 67.859.471/0001-20. Confirme na D16 o controlador de cada atividade e o papel da loja e dos fornecedores antes de aprovar o relatório. [Identificação da credora](../contratos/README.md#identificação-da-credora-e-publicação) · [Orientação da ANPD sobre o RIPD](https://www.gov.br/anpd/pt-br/canais_atendimento/agente-de-tratamento/relatorio-de-impacto-a-protecao-de-dados-pessoais-ripd)

## Registro das operações

| Operação | Dados, coleta e finalidade | Tratamento, acesso e retenção verificados no projeto |
| --- | --- | --- |
| Ficha inicial e anexos | Identificação e contatos do titular ou representante, RG ou CNH, endereço, extratos e documentos pertinentes. A loja preenche a ficha ou o cliente a envia pelo link da unidade. Os dados apoiam a análise humana e a conferência da operação. | Os documentos ficam em bucket privado e são abertos por rota autorizada, com URL assinada e auditoria. A retenção dos documentos de crédito usa política e lotes aprovados. [Regra do produto](../../PRODUCT.md) |
| Extração de extratos | O serviço tenta extrair texto nativo do PDF. Para imagem ou extrato escaneado, usa OCR quando configurado. A finalidade é organizar os dados financeiros que a equipe confere. | O worker interno lê os bytes durante a requisição. O histórico por página guarda fonte, motor, tamanho, confiança e hash. Quando a integração de IA está configurada e o OCR local é insuficiente, o fluxo pode usar leitura de imagens com o provedor configurado. Confirme com o fornecedor quais dados saem do ambiente, por quanto tempo e sob qual mecanismo de transferência. [Fluxo e limites do OCR](../operacao-visao.md#fluxo-de-leitura-de-extratos-analise-ia) |
| Comparação facial no link de identidade | Documento e quadros de selfie são tratados para conferir o titular e prevenir fraude. O titular vê o pedido de autorização antes da captura. | A versão descrita usa o worker interno. Documento e quadros são preservados em bucket privado, com hash, tentativa e vínculo à proposta; o resultado e a versão da política de limiares também são conservados. O acesso amarra o link à proposta, com validade e limite de tentativas. A decisão de crédito continua humana. [Comparação facial](../operacao-visao.md#captura-e-comparação-facial) |
| Identidade no aceite, piloto técnico | Documento de identidade e três selfies. O analista confere nome, CPF, rosto e vínculo com o signatário da venda. A prova serve ao contrato exato. | O bucket privado conserva as imagens vinculadas ao contrato e não as remove automaticamente após a decisão. O acesso é temporário e auditado. Permanecem a versão e a data da autorização, os hashes, o vínculo e a decisão. Financiamento empresarial vincula a prova ao representante. [Identidade no aceite](../operacao-visao.md#evidência-de-identidade-no-aceite) |

O controlador deve confirmar a hipótese legal por finalidade e a necessidade da biometria. A hipótese de prevenção à fraude e segurança do titular em identificação eletrônica está prevista no art. 11 da LGPD. O registro de autorização na interface é uma evidência do fluxo. A classificação de controlador, operadores, base legal e eventual transferência exige o arranjo real e os contratos dos fornecedores. [LGPD, arts. 5º, 11, 33, 37 e 38](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm)

## Riscos e controles

| Risco e impacto potencial | Salvaguarda e verificação pendente |
| --- | --- |
| Imagem vazada ou reutilizada para fraude. Impacto alto para o titular. | Buckets privados, acesso por papel, links curtos, auditoria e remoção técnica das imagens temporárias. Validar prazos do resultado, evidência, réplicas e backups, e comprovar a remoção pelo procedimento operacional. |
| Imagem ruim ou resultado divergente impede o aceite. Impacto alto quando o cliente não tem alternativa acessível. | Resultado inconclusivo, nova captura, revisão humana e retorno à leitura do contrato. Ensaiar com aparelhos reais e documentar o canal de atendimento para cliente que não consegue completar a captura. |
| Dados do extrato enviados além do necessário, inclusive a um fornecedor fora do Brasil. Impacto alto pela exposição financeira. | Priorizar texto nativo e OCR local. Conferir por fornecedor os campos enviados, retenção, finalidade, controles contratuais e local de tratamento antes de habilitar novo fluxo externo. |
| Identidade vinculada à pessoa ou ao contrato errado. Impacto alto na validade da prova. | Unidade e proposta verificadas no servidor, signatário registrado na venda, prazo e verificação do navegador. Executar casos de sessão vencida, segunda unidade, nova emissão do link e representante de empresa no ambiente isolado. |

As evidências técnicas incluem `tests/db/contract-identity-gate.sql`, os testes de OCR e captura no repositório e a documentação do worker. A homologação em câmera real, a calibração para o público atendido e a avaliação de risco residual ficam com o controlador. Mudança de finalidade, provedor, modelo facial, prazo de retenção ou perfil com acesso exige nova conferência. [Evidências do aceite](evidencias-aceite-eletronico.md) · [Operação da visão](../operacao-visao.md)

## Dados que faltam para aprovação

- Identificar encarregado e canal válido para titulares e ANPD. Conferir a publicação em `/privacidade` quando aplicável. [Resolução CD/ANPD 18/2024](https://www.gov.br/anpd/pt-br/acesso-a-informacao/institucional/atos-normativos/regulamentacoes_anpd/processo_integra_-resolucao_cd_anpd_no_18_2024.pdf)
- Registrar por operação a hipótese legal, categorias de destinatários, eventuais transferências, prazos aprovados e forma verificável de descarte, incluindo backups.
- Aprovar o protocolo de atendimento para correção, acesso, revisão e impossibilidade de captura. Registrar as medidas de mitigação, a pessoa responsável e o resultado da homologação.
