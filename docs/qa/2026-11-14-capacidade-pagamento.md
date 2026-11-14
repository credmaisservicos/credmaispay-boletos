# Capacidade de pagamento: validação e pendências (14/11/2026)

## Entregue e em produção
- Núcleo `src/lib/capacity/analyze.ts` (30% da sobra, centavos, 3000 bps; calendário real; recorrências; sinais). Migration `202611130190` (RLS, ajustes imutáveis, versões, teto de R$ 10 nas consultas do operador). Leitura de extratos pela IA no cron `analise-ia`. Despesas declaradas no formulário da loja. Cartão "Capacidade de pagamento" no operador.
- Correções do QA independente (commit `ba108e8`): sobrenome em comum não prova titularidade; nome comercial com INVESTIMENTO/APLICAÇÃO não exclui saída; chaves Pix mascaradas distintas não se fundem; dúvidas excluídas contam como pendência.
- Seguinte (este commit): o cartão lista também dúvidas que as regras excluíram ou contaram como renda (opção "Contar como renda"); testes de apresentação, de ajuste por destinatário e de persistência das despesas declaradas (action e formulário).
- Autoaprovação: nenhum código ou função de autoaprovação lê as tabelas novas (`grep` nas migrations: só a 190 as referencia). A análise de capacidade não influencia aprovação.

## Verificação
`pnpm.cmd test`, `lint`, `typecheck` locais; SQL e build no CI. Smoke de produção e acessos anônimos foram feitos pelo QA independente (38/38 e 11/11) na versão anterior.

## OCR e identidade: ver "Worker de visão" no fim deste documento
Atualização de 14/11/2026 (noite): o worker de visão (OCR RapidOCR/PP-OCRv4 e comparação 1:1 YuNet/SFace com sinal auxiliar MiniFASNet) foi implementado, publicado e está ativo; a captura facial existe por link de uso único. O que está homologado e o que continua pendente (teste físico anti-spoofing, QA ponta a ponta do OCR com IA) está na tabela final. A frase antiga "não implementado" deixou de valer.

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

## Worker de visão: OCR, captura e comparação facial (14/11/2026)
Código em `services/vision/`, operação em `docs/operacao-visao.md`. Commits: `47a68a6` (worker, captura, migration 192), `e5b8c5b`, `269fc22` (origem do extrato visível, limites medidos, suíte de QA), `f0afdad` (guarda de caixas ilegíveis, limpeza por IDs). Em produção: app `f0afdad` (rollback `crediario-boletos:rollback-269fc22`, antes `rollback-357758a`) e worker `f0afdad` (imagens da CI do mesmo commit; sha256 do artefato conferido antes do envio).

### Status honesto
| Item | Implementado | Configurado | Testado | Homologado |
|---|---|---|---|---|
| Texto nativo de PDF antes da IA | sim | ativo | 3 testes | não (sem extrato real) |
| OCR local (RapidOCR ONNX, PP-OCRv4), fila por claim/idempotente, limites de MIME/tamanho/páginas/pixels/tempo, origem por página | sim | ativo em produção (app e worker, rede interna) | 26 testes do worker no CI (PDF/PNG escaneado, ilegível, bomba de pixels, HTML/EXE/ZIP/script disfarçados, PDF corrompido, 429, prazo vencido), 7 de orquestração, 21 do cliente/captura | **não**: nenhum extrato real; precisão em extratos bancários reais desconhecida (OCR é conferido por humano; a tela mostra "OCR local: confira os valores") |
| OCR → IA de texto → lançamentos | sim | produção | **sim, no staging isolado** (43/43, ver abaixo): extrato escaneado sintético lido por OCR (confiança média ≈ 0,99), enviado à IA só como texto, 6 lançamentos gravados em centavos; segundo ciclo não relê nem gasta IA | não (extrato sintético; nenhum real) |
| Captura do cliente (link de 30 min, uso único, 1 link vivo por proposta, consentimento, 3 tentativas) | sim | ativo | SQL (CI, `tests/db/identity-ocr.sql`) e QA autenticado no staging: 37/37 verificações de identidade e papéis | não |
| Comparação 1:1 (YuNet + SFace) | sim | ativo | CI com retratos de domínio público (NASA): mesmo rosto "compatível" (cosseno ≈ 0,66), outra pessoa "divergente" (≈ 0,15); sem rosto/qualidade ruim → inconclusivo | **não**: limiares são os padrões do SFace, sem calibração com a população real |
| MiniFASNet (sinal auxiliar contra foto/tela) | sim | ativo | só o comportamento de decisão (estados, mediana, inconclusivo) e retratos reais fotografados no CI | **não**: sem teste físico com foto impressa, tela, replay e câmeras reais; **não é prova de vida**; sem teste de deepfake/injeção de câmera virtual |
| QA autenticado (operador admin/analista/financeiro, dono, equipe, outra loja, anônimo) | suíte `tests/e2e/40-visao-identidade.mjs` | – | staging: **43/43** (`docs/qa/2026-11-14-visao-qa-staging.log`). Rodadas anteriores com falhas reais: 37/43 (sem chave de IA) e 42/43 (defeito do próprio teste de idempotência) | não (ver pendências) |

### Medição de recursos (VPS compartilhada, 2 vCPU, 7,9 GB, swap 2,9/4 GB em uso)
Baseline (ociosa): CPU ociosa 61–67%, load 1,2–1,8, swap in/out ≈ 0, memória disponível 2,3 GB, `/entrar` do app 0,10–0,17 s.
Benchmark com limite do contêiner em 0,75 vCPU e 768 MB sem swap (`services/vision/bench.py`, fixtures sintéticos, 3 repetições):
| Caso | Latência (mediana) |
|---|---|
| OCR PDF escaneado de 1 página | 3,4 s (1 vCPU: 2,1–3,1 s) |
| OCR PDF de 5 páginas | 12,4 s (pior 18,2 s) |
| OCR PNG | 2,3 s |
| Identidade com 3 quadros de rosto real | 0,6 s (sem rosto: 0,12 s) |
Durante o benchmark: contêiner a ~80% de 1 CPU (limitado em 0,75, `nr_throttled` registrado), pico de memória 659 MB (limite 768 MB, 0 OOM), residente ocioso ≈ 440–600 MB; host com CPU ociosa média 27% (de ≈ 63%), load até 4,4, swap-out médio 0,77 MB/s e ≈ 85 MB a mais de swap em uso, memória disponível de 2,38 → 1,87 GB. **Latência do app durante o benchmark: mediana 0,12 → 0,13 s, máximo 0,17 → 0,23 s (sem regressão perceptível).**
Conclusão: cabe, com custo real de ≈ 0,5 GB de RAM residente e picos de CPU limitados, sempre sob concorrência 1, sem swap próprio e sem rede externa. O risco restante é pressão de memória num host que já usa swap; monitorar `free -m` e a latência do app nas primeiras semanas. Nada foi contratado; sem GPU, sem API paga de biometria/OCR.

### QA autenticado no staging (43/43) e como foi feito
Staging isolado do projeto crediario (banco, storage e `CRON_SECRET` próprios; Asaas sandbox; aprovação automática desligada), com a mesma imagem de app e de worker do commit `f0afdad`, depois publicada em produção. Para o ramo de IA, as duas chaves de IA (OpenAI/Anthropic, as já autorizadas) foram copiadas **no servidor** de `app.env` de produção para um arquivo temporário 600 e anexadas só ao app de staging por um `docker-compose` de override (sem imprimir valores); ao final o override e o arquivo foram removidos, o app recriado e confirmado 0 chaves de IA no staging. Nenhuma outra variável de produção foi copiada. Diferenças staging × produção: URL/chaves/banco do Supabase (reescritos pelo próprio compose do staging), Asaas sandbox, mesma imagem. Sem cobrança, repasse, bureau, e-mail ou WhatsApp.
- Fixtures: 2 lojas, 6 usuários (operador admin/analista/financeiro, dono, equipe, dono de outra loja), 3 propostas, extrato escaneado sintético, retratos de domínio público (NASA) para o rosto, ruído para o ilegível. Rosto: nunca enviado à IA; só texto/imagem do extrato sintético.
- Cobertura: isolamento por papel (operador sem crédito, dono de outra loja, anônimo recusados), token forjado/malformado/reutilizado/expirado/substituído, proposta trocada, sem consentimento, arquivo não-imagem, uma foto só, rosto igual (compatível ≈ 0,71, sem sinal de foto/tela), rosto diferente (divergente ≈ 0,16), sem rosto (inconclusivo), veredito só gravado pelo servidor (campos `status`/`overall` do navegador ignorados), resultado não altera o status da proposta, nenhuma selfie no storage, auditoria de criação/acesso ao documento/veredito, evidência por página só visível ao operador.
- Achados reais corrigidos no caminho: (1) o OCR **perdia uma linha em silêncio** (caixa com colunas separadas por espaços largos era lida em branco e descartada): o worker agora conta caixas ilegíveis (`unreadable`) e qualquer página com isso vai para a leitura por imagem; (2) a primeira versão do teste de idempotência passava de forma vazia (`undefined === undefined`); agora exige run `done`, `finished_at`, tokens > 0 e igualdade na 2ª execução, inclusive das páginas; (3) o cron de staging, na 2ª chamada, gerou pareceres de IA para 3 propostas antigas do staging: removidos (eram desta execução; staging voltou a 1 loja, 4 propostas, 2 usuários, 0 pareceres).
- Limpeza: somente por IDs de cada execução (`tests/e2e/cleanup-ids.sh`, `cleanup-storage-ids.mjs`), com contagem antes/depois: lojas 2→0, usuários 6→0, propostas 3→0, verificações 7→0, páginas até 1→0, objetos de storage 3→0, em cada uma das 4 execuções. Nada rodou por prefixo em produção; produção não recebeu dados de QA.

### Limites específicos
- O OCR (PP-OCRv4 em ONNX, modelo chinês/latino) **não preserva espaços** entre palavras (“EXTRATOCONTACORRENTE”) e pode devolver caixas em branco; o guarda de caixas ilegíveis evita perda silenciosa, mas o texto sem espaços depende da IA para separar contrapartes. Em extratos reais isto pode mandar muitas páginas à leitura por imagem (custo de IA como antes).
- Qualidade do OCR em extratos reais, e se 0,60 de confiança média é o corte certo, só se sabe com extratos reais (reduzir o corte reenvia mais documentos à IA paga; aumentar também).
- Anti-spoofing: nenhuma foto impressa, tela ou replay foi testado fisicamente. Não alegar resistência a deepfake/injeção.
- A loja gera o link (RPC e ação), mas o painel da loja não mostra o cartão de identidade (a leitura do resultado é só do operador com crédito, por desenho).
- Rollback: app `crediario-boletos:rollback-357758a` (imagem anterior) e `app.env.bak-pre-vision-20261114`; worker: `docker compose down` em `/opt/crediario-vision` e remover `VISION_*` do `app.env` (nenhuma migration destrutiva; backup `pg_dumpall` `backups/pre-vision-202611141703.sql.gz`, integridade conferida).
