# Worker de visão: OCR e comparação facial (operação)

Serviço próprio do projeto `crediario`, em contêiner isolado, 100% open source e sem custo por uso. Código em `services/vision/`, imagem construída pelo workflow **Vision worker** (nunca na VPS).

## O que faz
| Rota | Entrada | Saída |
|---|---|---|
| `POST /v1/ocr` | arquivo (PDF/JPEG/PNG, tipo lido dos bytes) | texto por página, confiança, origem `ocr`, `truncated`, `timed_out` |
| `POST /v1/identity/compare` | JSON: documento + 2–4 quadros (base64) | estados **separados** de comparação, qualidade e sinal anti-spoofing, mais `overall` |
| `GET /healthz` | – | `{"ok":true}` |

Modelos (fixados por commit/hash em `models.json`, dependências com hash em `requirements.txt`, licenças em `LICENSES.md`): RapidOCR + PP-OCRv4 (ONNX, Apache-2.0), YuNet (MIT), SFace (Apache-2.0), MiniFASNetV2 + V1SE (Apache-2.0).

## Limites e segurança
Autenticação por `VISION_TOKEN` (Bearer, comparação em tempo constante), rede Docker **interna** (sem internet; só os apps do `crediario` entram), usuário não-root, sistema de arquivos somente leitura, `cap_drop ALL`, 0,75 vCPU com peso baixo, 768 MB de RAM **sem swap**, `pids_limit`, concorrência 1 (2ª requisição simultânea recebe 429 `ocupado` e o app tenta de novo ou cai para a leitura por imagem). Tipo real pelos primeiros bytes (HTML/EXE/ZIP/script → 415), 15 MB, 12 páginas (excedente é marcado `truncated`), 25 Mpx (bomba de pixels → 413 antes de decodificar), prazo de 90 s com resultado parcial marcado `timed_out`. O arquivo existe só na memória da requisição: nada é gravado em disco nem em log. O conteúdo do cliente nunca é executado; o PDF só é rasterizado pelo PDFium.

## Fluxo de leitura de extratos (`analise-ia`)
1. Texto nativo do PDF (`unpdf`), sem OCR e sem imagem.
2. Sem texto (escaneado/foto): OCR local → o **texto** vai à IA (sem custo de visão). Só usado se completo e confiável (confiança média ≥ 0,60; ≥ 120 caracteres por página; sem estouro de prazo).
3. OCR indisponível/ocupado/ilegível: leitura por imagem da IA, como antes. O motivo fica em `application_statement_runs.ocr_error`.
Origem por documento e página em `application_document_pages` (fonte, motor, nº de caracteres, confiança, SHA-256 do texto; o texto em si não é guardado). Extrato já lido não é relido (`claim_statement_extraction`). Receita oftalmológica continua fora.

## Captura e comparação facial
1. Operador (permissão crédito) ou dono/equipe da unidade da proposta gera o link (`create_identity_capture`): token de 256 bits (só o hash fica no banco), 30 minutos, uso único, **um link vivo por proposta** (novo link invalida o anterior). Exige proposta enviada e foto (JPG/PNG) do documento de identidade.
2. O cliente abre `/identidade/<token>` no próprio aparelho, marca a autorização e a câmera tira 3 quadros. A rota `/api/identidade/<token>` reivindica o token de forma atômica (consentimento + no máx. 3 tentativas), grava auditoria do acesso ao documento, baixa o documento do bucket privado, chama o worker e **o servidor** grava o veredito (`finish_identity_capture`, só `service_role`). O navegador não envia nem influencia o resultado; o cliente não vê o veredito.
3. Estados separados: **comparação** (compatível/divergente/inconclusiva, cosseno SFace; ≥ 0,363 compatível, < 0,25 divergente), **qualidade** (rosto único, detecção, tamanho, nitidez, luz; qualidade ruim nunca vira “divergente”) e **sinal anti-spoofing** (MiniFASNet, mediana dos quadros; ≥ 0,70 sem sinal, ≤ 0,30 suspeito). `verified` exige os três favoráveis; falta de evidência é `inconclusive`. Isto **não é prova de vida homologada**: é um sinal auxiliar contra foto/tela estática, não testado contra impressão, tela, replay, injeção de câmera virtual ou deepfake.
4. Retenção: os quadros da câmera **não são gravados** (nem no bucket). Fica só o resultado numérico em `application_identity_checks.result`, legível apenas pelo operador com permissão de crédito. Biometria nunca vai à IA financeira nem ao parecer. O resultado não decide crédito, não recusa e não bloqueia.

## Evidência de identidade no aceite

A migration `202611260281_contract_identity_gate` prepara o vínculo da prova de RG ou CNH e selfie com a venda, o CPF do signatário e a versão exata do contrato. Para venda de empresa, usa o CPF do representante congelado na venda. A aceitação vincula a evidência em uma única transação, tanto pelo link quanto pela área do cliente ou pelo balcão. O registro privado guarda a versão e o horário do consentimento e os hashes das capturas. O resultado anterior da ficha continua independente.

A exigência começa desligada. A aplicação ainda não grava provas de aceite. O roteiro `tests/db/contract-identity-gate.sql` usa dados fictícios em banco descartável e reverte a transação. Para retirar a exigência de um piloto, volte `identity_required` para `false` enquanto o contrato estiver pendente. Preserve a evidência dos aceites já assinados.

Antes de ativar, homologue o envio de RG ou CNH e selfie, a revisão humana, o OCR com OpenAI e os pesos UniFace no worker privado. Valide o consentimento, a retenção e a proteção contra reapresentação. Reemitir um link revoga o anterior. Uma prova ainda corresponde à mesma venda, signatário, versão e texto depois dessa troca. A captura real deve ser vinculada ao desafio do link ou da sessão em uso e testada após reemissões e trocas de sessão.

## Configuração
`vision.env` (0600, em `/opt/crediario-vision`): `VISION_TOKEN=<segredo longo>`. No `app.env` do app: `VISION_URL=http://crediario-vision:8080` e o mesmo `VISION_TOKEN`; o app entra também na rede `crediario_vision`. Subir: `VISION_TAG=<sha> docker compose up -d --no-build` com a imagem carregada do artefato da CI. Sem `VISION_URL`/`VISION_TOKEN` o OCR fica “não configurado” (leitura por imagem como antes) e a captura devolve indisponível: nada é simulado.

## Reverter
`docker compose down` em `/opt/crediario-vision` e remover `VISION_*` do `app.env`: o sistema volta ao comportamento anterior (nenhuma migration é destrutiva).

## Medições e homologação
Ver `docs/qa/2026-11-14-capacidade-pagamento.md` (tabela implementado/configurado/testado/homologado e métricas).
