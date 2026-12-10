# Worker de visão: OCR e comparação facial (operação)

Serviço próprio do projeto `crediario`, em contêiner isolado, 100% open source e sem custo por uso. Código em `services/vision/`. A imagem é preparada e validada fora da VPS.

## O que faz
| Rota | Entrada | Saída |
|---|---|---|
| `POST /v1/ocr` | arquivo (PDF/JPEG/PNG, tipo lido dos bytes) | texto por página, confiança, origem `ocr`, `truncated`. Prazo excedido retorna HTTP 504 `timeout` sem texto parcial |
| `POST /v1/identity/compare` | JSON: documento + 2–4 quadros (base64) | comparação, qualidade, sinal antiapresentação, `overall` e `thresholds_version` |
| `GET /healthz` | – | `{"ok":true}` |

Modelos (fixados por commit/hash em `models.json`, dependências com hash em `requirements.txt`, licenças em `LICENSES.md`): RapidOCR + PP-OCRv4 (ONNX, Apache-2.0), YuNet (MIT), UniFace/AuraFace R100 (Apache-2.0), MiniFASNetV2 + V1SE (Apache-2.0).

## Limites e segurança
Autenticação por `VISION_TOKEN` (Bearer, comparação em tempo constante), rede Docker interna sem saída para a internet, usuário sem privilégios, sistema de arquivos somente para leitura, `cap_drop ALL` e `pids_limit`. CPU e memória são limitados pelo Compose; na VPS atual são 1 vCPU e 1 GiB. A concorrência padrão é 1. Uma segunda requisição que não conseguir vaga recebe 429 `ocupado`.

O tipo do arquivo vem dos primeiros bytes. O OCR aceita até 22.000.000 bytes e lê até 12 páginas. Mais páginas acionam `truncated`. Na comparação facial, cada imagem decodificada aceita até 15 MiB e o corpo JSON aceita até 45 MiB. Os limites são os padrões do worker. Uma imagem acima de 25 megapixels recebe 413 antes da decodificação. O prazo padrão de processamento é 90 s. A API descarta resultados parciais após o prazo e responde 504. O cliente também descarta respostas de versões anteriores com `timed_out` verdadeiro. Os arquivos ficam em memória durante a requisição e o PDFium rasteriza os PDFs.

## Fluxo de leitura de extratos (`analise-ia`)
1. Texto nativo do PDF (`unpdf`), sem OCR e sem imagem.
2. Sem texto (escaneado/foto): OCR local → o **texto** vai à IA (sem custo de visão). Só usado se completo e confiável (confiança média ≥ 0,60; ≥ 120 caracteres por página; sem estouro de prazo).
3. OCR indisponível/ocupado/ilegível: leitura por imagem da IA, como antes. O motivo fica em `application_statement_runs.ocr_error`.
Origem por documento e página em `application_document_pages` (fonte, motor, nº de caracteres, confiança, SHA-256 do texto; o texto em si não é guardado). Extrato já lido não é relido (`claim_statement_extraction`). Receita oftalmológica continua fora.

## Captura e comparação facial
1. Operador (permissão crédito) ou dono/equipe da unidade da proposta gera o link (`create_identity_capture`): token de 256 bits (só o hash fica no banco), 30 minutos, uso único, **um link vivo por proposta** (novo link invalida o anterior). Exige proposta enviada e foto (JPG/PNG) do documento de identidade.
2. O cliente abre `/identidade/<token>` no próprio aparelho, marca a autorização e a câmera tira 3 quadros. A rota `/api/identidade/<token>` reserva o link de forma atômica, audita o acesso, baixa o documento privado e envia as imagens ao worker. O servidor grava o veredito por `finish_identity_capture` (`service_role`). Configuração inválida, resposta inválida, serviço ocupado ou indisponível devolvem a tentativa ao link ainda vigente. Uma indisponibilidade no terceiro envio também preserva o link. Uma reserva abandonada conta para o limite de três tentativas.
3. O resultado registra a política de limiares `uniface-auraface-minifasnet-v1`, os estados de comparação, qualidade e o sinal auxiliar de foto ou tela. No cosseno AuraFace, ≥ 0,30 é o ponto inicial de compatibilidade e < 0,20 é divergência; a faixa intermediária é inconclusiva. No MiniFASNet, a mediana ≥ 0,70 indica ausência de sinal e ≤ 0,30 gera alerta. `verified` exige comparação compatível, qualidade suficiente e ausência de sinal. `failed` indica divergência com qualidade suficiente. Um alerta de apresentação isolado mantém `overall` como `inconclusive`. O operador de crédito vê o histórico por link, tentativa, indisponibilidade e evidências preservadas. A homologação do sinal em câmeras, impressões, telas e apresentações físicas continua pendente.
4. Retenção: o documento e cada quadro válido são gravados antes do processamento no bucket privado `identity-evidence`, com SHA-256, MIME, tamanho, tentativa e vínculo à proposta. O operador só abre por rota autorizada, auditada e URL assinada de 60 s. Biometria nunca vai à IA financeira nem ao parecer. O resultado não decide crédito, não recusa e não bloqueia.

## Evidência de identidade no aceite

A exigência começa desligada. As migrations `202611260351_contract_identity_context` e `202611260352_contract_identity_review` preparam o piloto manual. A captura pelo link aparece quando a aplicação tem `CONTRACT_IDENTITY_CAPTURE_ENABLED=1` e o contrato pendente tem `identity_required=true`. Após enviar RG ou CNH e três selfies, o cliente volta ao contrato. Pode ler o texto enquanto aguarda revisão. O formulário de assinatura abre após confirmação do analista, no mesmo navegador.

O operador com permissão de crédito acessa a fila em `/operador/identidade` e abre os arquivos do bucket privado por links assinados de 60 s. O acesso e a decisão são auditados. O analista confere documento, nome, CPF e rosto e registra a justificativa ou pede novas fotos. O link do cliente é válido por até 72 horas desde a captura, mas a evidência não é removida automaticamente após a decisão; a tela histórica pode reabrir os arquivos conforme a política de acesso. O cron de saúde não apaga evidências de identidade.

O registro privado conserva a versão e a data do consentimento, os hashes das fotos, a decisão, o vínculo com o signatário e o contrato exato. Para comprador empresarial, o vínculo usa o CPF do representante congelado na venda. A transação do aceite exige a prova do link vigente e do mesmo navegador. A reemissão do link pede nova captura. O piloto coleta pelo link. O app exige prova própria da sessão e o balcão bloqueia o aceite quando a exigência está ativa. Os contratos já assinados preservam a evidência.

**Aprovação automática (30/11/2026).** No consentimento 4 (comparação automática e leitura do CPF aceitas), logo após o envio a aplicação compara o rosto com a foto do documento no serviço de visão e lê o CPF do documento. A captura é aprovada sem analista somente com rosto `verified`, antifraude `no_signal` e CPF igual ao do signatário (`record_contract_identity_auto_review`). Qualquer outro resultado, inclusive serviço indisponível, fica na fila do analista com o resultado registrado em `contract.identity_auto_checked`. O consentimento 3 compara automaticamente sem leitura do CPF e sempre vai ao analista. A aprovação automática mantém as imagens com o mesmo vínculo e controles da revisão manual.

`tests/db/contract-identity-gate.sql` usa dados sintéticos e reverte a transação. Para encerrar a exigência de um piloto, volte `identity_required` para `false` enquanto o contrato estiver pendente e desligue `CONTRACT_IDENTITY_CAPTURE_ENABLED`. Preserve a evidência dos aceites já assinados.

O envio ao OCR OpenAI ainda depende de homologação. A API de OCR aceita imagens e retorno estruturado. A configuração `store: false` controla o estado da resposta, e os registros de monitoramento de abuso têm regras próprias. Confirme tratamento e retenção das imagens antes de qualquer envio. [Entradas de imagem na OpenAI](https://developers.openai.com/api/docs/guides/images-vision) · [Controles de dados na OpenAI](https://developers.openai.com/api/docs/guides/your-data)

### Comparação facial UniFace no aceite

O comparador integrado usa AuraFace R100 via UniFace. O arquivo `auraface_r100.onnx` é baixado por URL fixa, conferido por SHA-256 e carregado apenas no worker local. A origem do peso, a licença e a adequação ao tratamento biométrico devem permanecer na revisão jurídica antes de uso comercial ampliado. [Pesos AuraFace](https://github.com/yakhyo/auraface-onnx) · [Atribuição do UniFace](https://github.com/yakhyo/uniface/blob/main/docs/license-attribution.md)

A versão fixada UniFace `4.4.1` oferece a interface `BaseRecognizer` para ONNX local. A prova fixa essa versão, verifica o hash antes de carregar o modelo e usa CPU com uma imagem sintética. Ela confere apenas se a saída tem 512 valores finitos. As quatro regressões rodam sem pesos ou biblioteca UniFace. O teste de inferência real requer o arquivo local com hash verificado e as dependências fixadas no ambiente Linux. [Interface de modelos locais](https://github.com/yakhyo/uniface/blob/main/docs/recipes/custom-models.md#add-custom-recognition-model) · [Artefatos UniFace 4.4.1](https://pypi.org/project/uniface/4.4.1/#files)

```sh
python -B -m unittest discover -s services/vision/tests -p test_uniface_contract_probe.py
# Inferência real em ambiente isolado, com rede desligada e artefatos já conferidos.
python -B services/vision/tests/qa_uniface_contract.py /caminho/local/auraface_r100.onnx
```

Antes de publicar mudanças no worker, valide Linux/Python 3.12 com dependências e pesos fixados por hash. O UniFace declara `opencv-python`, `scikit-image`, `scipy` e `requests`; o worker mantém apenas OpenCV headless. Confirme a compatibilidade sem instalar duas distribuições de `cv2` e meça inicialização, memória e latência. [Dependências do UniFace 4.4.1](https://github.com/yakhyo/uniface/blob/main/pyproject.toml) · [Configuração do worker](../services/vision/Dockerfile)

Use o mesmo comparador em propostas e aceite, sempre como auxílio à revisão humana. Calibre os limiares com RG/CNH, câmeras e iluminação reais e confira acessibilidade e sinal auxiliar em testes controlados de foto impressa, tela e replay. A indisponibilidade e a evidência insuficiente seguem para revisão humana. A prova local usa stubs; a inferência real e a homologação física continuam sendo gate de publicação.

## Configuração
Na VPS atual, `app` e `vision` são serviços do Compose Coolify do próprio Crediário e compartilham a rede privada `crediario_vision`. O worker está fixado na imagem `crediario-vision:<commit>`, com 1 CPU, 1 GiB de memória, filesystem somente leitura, capabilities removidas e limite de processos; o endpoint não é publicado na internet. A aplicação mantém `VISION_URL` e `VISION_TOKEN` apenas no ambiente privado do servidor. A prontidão autenticada do worker inicializa os modelos; o healthcheck Docker atual confirmou esse estado. Atualize o serviço pelo fluxo de release do Crediário, validando a imagem antes da ativação. Não use o Compose antigo em `/opt/crediario-vision`.

Sem `VISION_URL`/`VISION_TOKEN`, o OCR fica “não configurado” (leitura por imagem como antes) e a captura devolve indisponível: nada é simulado. O resultado facial continua sendo evidência auxiliar; não decide crédito nem substitui revisão humana onde ela é exigida.

## Reverter
Reverta a release pelo procedimento de rollback do Crediário. Não remova variáveis nem derrube o Compose compartilhado para desligar o worker; isso também afetaria a aplicação em produção.

## Medições e homologação
Ver `docs/qa/2026-11-14-capacidade-pagamento.md` (tabela implementado/configurado/testado/homologado e métricas).

O [relatório técnico de impacto](legal/impacto-identidade-e-ocr.md) registra as operações, os dados tratados, os controles de cada fluxo e as verificações que aguardam aprovação.
