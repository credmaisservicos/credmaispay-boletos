# Publicação 8ee94171b51c em 28/11/2026

Commit completo: `8ee94171b51c0faa2b6ecbe9343861f18d9a3eb3`. A branch `main` e a tag `release-8ee94171b51c` apontam para esse commit.

| Evidência | Valor |
| --- | --- |
| Base da imagem | `066355a3ff74397727ca774093b5713b833d29e2` |
| SHA-256 do pacote do build local | `02995fd6ace130d7a737a1906a1728fb31bf7be4d4c95fe8bedbabc367d109d6` |
| Imagem em homologação e produção | `sha256:7f83a277a0be57e87127ca9d1c432b2c05b80edf27ec92e3fa8320d7262e4d32` |
| Ativação em homologação | 08h36min23s, horário de Brasília |
| Ativação em produção | 08h43min59s, horário de Brasília |
| Imagem verificada para reversão | `sha256:f45e3d5fbaf254b5a515088741bf0f43f66d953907e530972cafe73a73027b13` |
| SHA-256 do arquivo de rollback | `27ccdbf7db33bf26f3e22ae63cb9e52a9180bc645268b4775af9b6da8630cb48` |

## Validação

- Build, lint, tipos e 1.778 testes Node passaram. O diff de migrations, testes SQL e lockfile está vazio contra o release anterior. Os bancos registram 209 recibos cada, com a migration 496 como a mais recente.
- A página de privacidade passou a caber em 320 px. A rodada incluiu privacidade, termos e exclusão de conta nas seis larguras. No painel do operador, o HTML chegou com `no-store` e `no-transform`. O navegador confirmou a ausência do script de decodificação de e-mail e de avisos de CSP.
- Chrome, Edge e Firefox passaram em 72 verificações cada. Na primeira rodada do WebKit para Windows, três navegações rápidas relataram falha de requisições RSC. A rodada com página isolada por navegação, aguardando os recursos, passou nas 72 verificações, com zero falhas RSC e de CSP. As sessões sintéticas dos três perfis foram revogadas. O teste em Safari iOS real permanece pendente. [Matriz e resultados](../../qa/conferencia-entregas-antigravity.md#matriz-de-navegadores-em-homologação)
- A suíte de importação pelo painel confirmou um CSV, o modelo salvo e o relatório sem dados pessoais. Um lote de 501 linhas foi acompanhado até a conclusão. O cron autenticado processou duas partes e o banco confirmou uma inclusão, 500 rejeições e um aviso interno. A rota também passou a rodar a cada minuto no agendador de homologação. O primeiro registro automático depois da alteração ocorreu às 08h46 de Brasília, com a fila vazia. A configuração anterior foi preservada para reversão. [Jornadas de QA](../../qa/matriz-permissoes-e-jornadas.md)
- A prova isolada da imagem abriu login e CSS nos dois perfis e os painéis de Saúde, Operador, Loja e Rua. Os dois contêineres ativos responderam internamente `{"ready":true}` e o agendamento foi retomado. Os hosts públicos dos painéis responderam 503 no modo de manutenção. A API recusou acesso sem credencial com 401.
- As cópias pré-ativação de homologação e produção passaram na conferência de integridade. A ativação reutilizou o arquivo de rollback conferido e a tag de produção apontou para a imagem anterior. O servidor tinha 1,2 GB livres na verificação após a publicação.

## Escrita da API em homologação isolada

Às 08h50 de Brasília, um contêiner temporário da mesma imagem usou a configuração de inicialização de homologação, a rede do banco de teste e chaves de teste restritas à loja fictícia. As requisições de escrita criaram um produto e um cliente. A repetição trouxe o mesmo resultado com `Idempotency-Replayed: true`. O reaproveitamento da mesma chave com outro conteúdo retornou 409. Uma chave de leitura recebeu 403 na escrita e a chave revogada recebeu 401. A importação de clientes exigiu a declaração de base legal.

O banco confirmou dois registros distintos de idempotência e um evento de auditoria para cada importação e para a base legal. As duas chaves foram revogadas, a unidade foi desativada e o contêiner temporário foi removido. A conferência final encontrou a API pública desabilitada em homologação e produção. A integração com um ERP parceiro continua pendente.
