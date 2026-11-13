# Termo do cliente e tela de aceite

## Escopo

Decisão confirmada pelo usuário: CredMaisPay/Ágil é a credora e a loja vende o produto. Nova versão do modelo, endereços ausentes sem fragmentos fictícios, vencimentos separados, PDF A4 com hierarquia e páginas, leitor compartilhado pelo app e portal, formulário com consentimento explícito e erro de conexão visível. Entrada de cartão deixa de ser exibida como QR Pix.

Nenhum aceite foi registrado pelo agente. A migration não reescreve contratos existentes. Somente o termo de homologação ainda pendente poderá ser regenerado pela função autorizada depois da publicação. Não há aprovação ou envio de repasse nesta alteração.

## Evidências

- 431 testes Node passaram, incluindo sete cenários de apresentação, falhas de conexão, integridade do PDF e reconhecimento de links oficiais de cartão.
- Lint sem avisos, tipos e build de produção passaram. A suíte foi repetida após a correção da revisão, mantendo os 431 testes aprovados.
- Migration 182 e teste `tests/db/contract-experience.sql` passaram em transação revertida na base do projeto: credor, endereço ausente, valores exatos, vencimentos, estado pendente, hash e proteção dos textos aceitos.
- Na conferência operacional, a função antiga de regeneração falhou por duplicidade: o trigger pulava o DELETE do documento pendente. Migration 183 passa a regenerar em lugar, somente quando pendente, e registra auditoria. A falha foi reproduzida antes da correção; o teste transacional passa com a correção e confirma recusa para contrato aceito.
- PDF de prévia conferido em duas páginas; nenhum bloco fora dos limites úteis.
- Tela montada com os componentes reais conferida em 320, 390 e 768 pixels, sem rolagem horizontal. Nenhum formulário foi submetido nessa inspeção.
- Revisão independente encontrou e corrigiu a ocultação indevida de todas as cláusulas; a preferência volta a cobrir apenas valores. Regressão vista falhar e passar após a correção. Sem achados importantes restantes no escopo revisado.

## Limites

A alteração não comprova homologação de Pix, cartão, compensação bancária, baixa por webhook nem repasse. O boleto de teste foi identificado pelo código de barras do comprovante; na última consulta ainda aguardava compensação no Asaas.

## Publicação

- Commit da imagem: `3f5cf9cf6397c43dd8d391dfac4cffbdfbbd1f96`; workflow `43348935793` concluído com sucesso. A cota de artifacts acionou o fallback já existente para release privada, com o mesmo arquivo produzido pelo runner.
- SHA-256 do arquivo conferido no cliente e na VPS: `f3dad1052f17908041d7543c3fc943c60619df93b96778a0031a0efb465575f8`. Imagem executada: `sha256:dfb7563e223f9ba0938ba4fca818d944a6b6534b061d747c6d797857a282ef59`.
- Migrations 182 e 183 aplicadas com `ON_ERROR_STOP` e transação única após backups `pg_dumpall` verificados em `/opt/crediario-boletos/backups/`. Rollback da imagem: `crediario-boletos:rollback-contract182-e38f974`.
- Aplicativo saudável após `docker compose up -d --no-build --no-deps app`; nenhum build na VPS. Manifestos privados da homologação preservados fora do container e restaurados após a atualização.
- Conferência publicada em 13/11/2026 às 02:08 UTC: portal e PDF retornam 200; leitor novo, consentimento explícito, credora/vendedora, endereço, cartão e integridade do PDF conferidos. Termo de teste na versão 8, ainda pendente, sem `accepted_at`.
