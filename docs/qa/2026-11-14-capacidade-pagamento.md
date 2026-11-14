# Capacidade de pagamento: validação e pendências (14/11/2026)

## Entregue e em produção
- Núcleo `src/lib/capacity/analyze.ts` (30% da sobra, centavos, 3000 bps; calendário real; recorrências; sinais). Migration `202611130190` (RLS, ajustes imutáveis, versões, teto de R$ 10 nas consultas do operador). Leitura de extratos pela IA no cron `analise-ia`. Despesas declaradas no formulário da loja. Cartão "Capacidade de pagamento" no operador.
- Correções do QA independente (commit `ba108e8`): sobrenome em comum não prova titularidade; nome comercial com INVESTIMENTO/APLICAÇÃO não exclui saída; chaves Pix mascaradas distintas não se fundem; dúvidas excluídas contam como pendência.
- Seguinte (este commit): o cartão lista também dúvidas que as regras excluíram ou contaram como renda (opção "Contar como renda"); testes de apresentação, de ajuste por destinatário e de persistência das despesas declaradas (action e formulário).
- Autoaprovação: nenhum código ou função de autoaprovação lê as tabelas novas (`grep` nas migrations: só a 190 as referencia). A análise de capacidade não influencia aprovação.

## Verificação
`pnpm.cmd test`, `lint`, `typecheck` locais; SQL e build no CI. Smoke de produção e acessos anônimos foram feitos pelo QA independente (38/38 e 11/11) na versão anterior.

## NÃO implementado (pendência real)
PaddleOCR, YuNet/SFace, MiniFASNet e captura facial. Nada disso existe em produção; o painel mostra identidade "Não configurada". Motivo medido em 14/11/2026 na VPS compartilhada: 2 vCPU com load médio ≈ 1,8–2,1 (já saturado), 7,9 GB de RAM com ≈ 2,3 GB disponíveis, app com limite de 512 MB. Rodar OCR/rosto ali sem medir impacto nos outros projetos é risco real, e a avaliação anti-spoofing exige fotos impressas, telas, replay e câmeras reais que não existem neste ambiente. Próximo passo seguro: serviço isolado em contêiner próprio do projeto `crediario` com limite de CPU/RAM e fila de 1, versões/hashes/licenças dos pesos fixados, benchmark fora de horário de pico, e só então captura. Até lá, nada é "verificado".

## Limites desta validação
Sem QA visual autenticado (contas sintéticas desativadas; navegador de teste indisponível). Nenhum extrato real foi lido ainda por IA em produção.

## Auditoria visual de todas as telas (14/11/2026)
Método: servidor local em modo fictício (`ENABLE_PRODUCTION_DEMO_PREVIEW`), Chrome via CDP, 150 páginas dos 4 painéis (loja, operador, rua, cliente) em desktop 1440 e celular 390; passadas extras no tema escuro e em 320 px; detectores de rolagem horizontal, controles fora da tela, contraste, rótulos, imagens quebradas e sobreposição, mais revisão visual das capturas de celular. Dados fictícios; nada gravado em produção.
Corrigido: `/loja/clientes/importar` quebrava (arquivo `template.ts` é nome reservado do App Router); valor da parcela invisível (preto sobre preto) no cartão do app do cliente; "Agora no balcão" (título em 3 linhas, contador vazando, botão cortado); filtros do funil comercial em pílulas gigantes; título das 20 subpáginas de configurações deslocado à direita no celular; rótulos de semana em Cobranças ("21 de"); atalhos de teclado da busca empilhados; eixo do gráfico de auditoria sobreposto; e-mail do título vazando em Minha conta; "R$ 0,00" colado ao rótulo em Custos; "12textos" em Mensagens; calendário "Novembro De 2026"; valores quebrando no painel gerencial; cabeçalho de safra; mês de tesouraria; botão "Atualizar situação" com ícone solto; chips de acompanhamento da rua cortados; contraste de datas de notificações, dias de cobrança, quadrantes de risco e lançamentos cancelados.
Não corrigido / observado: anel pulsante do indicador "ao vivo" lembra um botão de opção quando o movimento é reduzido (corrigido só para essa preferência); botão flutuante "Ajuda" cobre texto à direita no celular; `/operador/suporte` avisa chave repetida só com os dados de demonstração. Sem QA autenticado com dados reais.

### Segunda rodada (desktop, tema escuro e referências)
Revisão visual dos desktops: loja (45), rua (6) e cliente (6 de 17) por inteiro; operador: 36 de 82 páginas em folhas de contato de baixa resolução, o restante por detectores. Tema escuro: detector em todas as páginas e revisão visual de 4 telas de celular. Corrigido: KPIs do painel gerencial quebravam antes dos centavos (desktop e celular), datas "De Novembro", lista de alertas comerciais recuada, notas de recebimento coladas, botão Ajuda cobrindo conteúdo (agora só ícone até o mouse passar) e contraste do cartão de material no tema escuro. Referências de mercado consultadas (portfólios de SaaS fintech: grade de 12 colunas, espaçamento de 8 pt, cartões modulares, bento): o app já segue esse padrão, então não houve redesenho. Pendente: revisão visual em alta resolução das 46 páginas restantes do operador e das 11 restantes do cliente no desktop; 320 px só por detector.

### Terceira rodada: Montar relatório e detector de CSS sobrescrito
`/operador/relatorios/montar` estava quebrada no desktop (caixas de seleção de 44 px, rótulos à direita, passos espremidos em 380 px e resumo de 680 px): outra regra de `form` virava o assistente em flex e anulava a grade. Corrigida e conferida em captura. Como nenhum detector pegou isso, criei um detector de `display` declarado e sobrescrito (grade que virou flex) e rodei nas 150 páginas: sobraram só quatro casos (`store-filter-grid`, `notification-batch`, `desk-search`, `search-form`), todos camadas intencionais do mono.css e visualmente corretos. Revisão visual em desktop agora cobre também 24 páginas de configurações e operador adicionais; segue sem revisão em alta resolução parte das 46 páginas restantes do operador e 11 do cliente.

### Quarta rodada: Lembretes, lista da loja no celular e detector de texto colapsado
Corrigidos: Lembretes do operador (`/operador/tarefas`) mostrava o texto uma letra por linha (a regra de linha de `.ob-list` deu 0 px à coluna do cartão); lista de solicitações da loja no celular quebrava o nome do cliente em 3 linhas ao lado da situação (agora nome, situação, produto e valor em linhas); nota sob o valor nos cartões de lojas do painel gerencial no celular; miniaturas de materiais cortadas. Novo detector (texto espremido em coluna estreita) rodou em 300 combinações de página e tamanho: os demais achados eram células de tabela com quebra intencional ou textos só para leitor de tela.

### Quinta rodada: 320 px e tema escuro no desktop
Revisão visual de 6 telas a 320 px e 4 telas do tema escuro no desktop (loja, painel gerencial, lembretes, solicitações): o cartão "Meta da loja no mês" estourava a borda a 320 px (corrigido); o tema escuro está coerente. Sem outros defeitos nessas telas.

### Sexta rodada: larguras 320, 768 e 1024 em todas as páginas
Varredura de rolagem horizontal, controles fora da tela e texto espremido em 450 combinações (150 páginas x 3 larguras). Achados reais corrigidos: fila de análise a 1024 px espremia o nome do cliente em 27 px (o layout em coluna única agora vale até 1280 px); campos e botões que passavam da margem em 320 px (loja: clientes, fichas, orçamentos, simulador, solicitações; operador: caixa) ganharam limite de largura e quebra de linha. Restam observações menores sem reteste: rolagem horizontal de 12 px em `/operador/saude-lojas` e 7 px em `/rua/oportunidades` a 1024 px, e um formulário de `/operador/restricoes` a 768 px encostando na barra de rolagem.

### Sétima rodada: pendências da varredura de larguras
Reexecutada em 450 combinações. Corrigido: quadro de oportunidades da equipe de rua passava 7 px da borda entre 1000 e 1140 px (4 colunas só a partir de 1140 px); linhas de parcelas do simulador a 320 px empurravam os botões Ver/Usar para fora do cartão (agora quebram dentro dele); limites de largura nos cartões de KPI e nomes da loja a 320 px. Os achados em `/operador/restricoes` (768 px), `/operador/caixa` e `/loja/fichas` eram controles dentro de `<details>` fechado (sem efeito visível). Sem causa identificada: rolagem horizontal de 12 px em `/operador/saude-lojas` a 1024 px (a tabela larga está num contêiner com rolagem). A lista de alertas em Orçamentos ainda tem um recuo à esquerda de cerca de 40 px a 320 px.

### Oitava rodada: pendências fechadas
Corrigido e conferido: rolagem de 12 px em `/operador/saude-lojas` (rótulos da matriz de risco passavam do cartão; agora o cartão recorta e o rótulo quebra; medição 0 px); lista da loja `/loja/clientes` a 320 e 390 px (a coluna do nome era esticada pelas etiquetas e o nome quebrava em "Mende / s"; agora o valor desce abaixo do nome; capturas conferidas); recuo de 17 px dos itens do alerta comercial em Orçamentos.

### Nona rodada: detector de larguras reexecutado após as correções
450 combinações (150 páginas x 320, 768 e 1024 px): restam apenas controles dentro de `<details>` fechado e a faixa de abas com rolagem horizontal própria (intencional). Corrigido nesta rodada: cartões de Orçamentos a 320 px passavam da margem (a grade usava mínimo fixo de 280 px; agora `min(100%, 280px)`), conferido por medição. O alinhamento dos alertas comerciais foi conferido em captura.

## Capacidade da VPS e plano de OCR/identidade (medido em 14/11/2026)
Medição somente leitura, projeto `crediario` e vizinhos intactos: 2 vCPU (AMD EPYC), carga média ≈ 2, CPU ociosa entre 40% e 70% (vmstat, 5 amostras); RAM 7,9 GB com 2,2 GB disponíveis; **swap em uso: 2,9 de 4 GB**; disco 42 GB livres; app com limite de 512 MB e uso de ≈ 123 MB.
Consequência: ligar PaddleOCR com `paddlepaddle` (≈ 1–1,5 GB de RAM em inferência) aprofundaria o swap de um servidor compartilhado: **não ativado**. Alternativa que cabe e usa os mesmos modelos PP-OCR (Apache-2.0): RapidOCR em ONNX Runtime (≈ 200–400 MB), em worker isolado com `mem_limit`, concorrência 1, timeout e fila; YuNet + SFace + MiniFASNet em ONNX (≈ 150–300 MB). Nenhum desses foi construído ainda.

| Item | Implementado | Configurado | Testado | Homologado |
|---|---|---|---|---|
| Texto nativo de PDF antes da IA (sem OCR, sem imagens) | sim | ativo no cron `analise-ia` | 3 testes (`tests/pdf-text.test.mjs`) | não (sem extrato real em produção) |
| Leitura de extratos por IA, cálculo, ajustes | sim | ativo | testes unitários e SQL (CI) | não |
| OCR open source (RapidOCR/PaddleOCR) | não | não | não | não |
| Captura e comparação facial (YuNet/SFace) | não | não | não | não |
| Anti-spoofing (MiniFASNet) | não | não | não | não |
Pendência específica: construir o worker de visão como imagem própria no CI (modelos fixados por hash) e medir latência e memória real sob carga limitada antes de qualquer ativação; avaliação de anti-spoofing exige fotos impressas, telas e câmeras reais.
