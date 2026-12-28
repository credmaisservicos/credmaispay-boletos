# Operação do CredMaisPay Boletos

## Triagem de incidente

Registre início e fim em horário de Brasília, ambiente, SHA do aplicativo, rotina afetada, unidades envolvidas e protocolos internos. Guarde os registros com acesso restrito. Remova nomes, documentos, credenciais, links assinados e dados bancários dos trechos enviados ao suporte. Antes de intervir, confirme se o incidente afeta o aplicativo, o integrador ou os dois.

No operador, use **Ajustes › Monitoramento do sistema** para conferir a última execução bem-sucedida e os erros de cada rotina. Compare com `/api/ready` do aplicativo e com a hora em que a fila começou a crescer. O aplicativo compartilha a VPS com outros projetos. Atue apenas nos contêineres, redes e diretórios do projeto `crediario`.

| Incidente | Diagnóstico e recuperação |
| --- | --- |
| Asaas indisponível ou resposta incerta | Confira a configuração, a conciliação e a referência externa da operação. Preserve a operação original. Consulte-a pelo procedimento de conciliação antes de reemitir boleto, liberar outra antecipação ou registrar a baixa. Só encerre o caso quando a última resposta verificável e o razão concordarem. |
| WhatsApp desconectado | Confira a instância configurada e os estados dos envios. Restabeleça a conexão da instância do projeto. Verifique o destino de homologação e os horários permitidos antes de retomar. Reagende pelo painel apenas mensagens cuja falha esteja confirmada. [Operação da Evolution](../operacao-whatsapp.md) |
| Webhook do Asaas parado | Confira o último evento aceito, a URL HTTPS e o estado da fila de entrada. Compare a referência e o horário com o painel do provedor. Reconcilie pelo fluxo auditado os eventos que ficaram pendentes. Reenvios devem manter o identificador original. [Roteiro de homologação do Asaas](../qa/homologacao-asaas.md) |
| Fila de boletos travada | Confira o cron de boletos, a fila de conciliação e a situação do contrato e da parcela. Uma criação incerta aguarda consulta ao Asaas pela referência original. Mantenha bloqueada a reemissão enquanto houver cobrança possivelmente ativa. Valide a recuperação com uma parcela controlada em homologação e confira se a fila volta a baixar. |
| Disco do banco cheio | Confirme espaço e inodes do volume do projeto e compare o crescimento de tabelas, WAL e backups. Preserve o último backup verificado. Pause gravações opcionais do projeto se o disco estiver perto de esgotar. Libere apenas artefatos expirados do projeto previstos na retenção ou amplie o volume. Preserve arquivos do Postgres e dos demais projetos. Antes de retomar, valide a conexão, as gravações de teste autorizadas e a continuidade das rotinas. |
| TLS, DNS ou Cloudflare | Confira separadamente os domínios do operador, lojista e API, incluindo expiração do certificado, DNS e resposta HTTPS. Compare a lista de origem com o middleware `cloudflare-only` documentado em `AGENTS.md`. Corrija somente a rota do projeto. Valide os três hosts, `/api/ready` e o bloqueio do acesso direto à origem. |
| Credencial exposta | Restrinja o acesso afetado, preserve a trilha de auditoria e registre a janela de exposição. Gere o novo valor no provedor, ajuste os consumidores correspondentes e revogue o anterior. Para credencial sob exposição ativa, revogue imediatamente e trate a indisponibilidade como incidente. Valide o consumo pelo serviço e retire temporários. Siga o inventário de rotação abaixo. |

No piloto da fila Asaas, instale primeiro a versão de `deploy/cron.sh` que chama `/api/cron/asaas-webhooks`. Confira a execução e os eventos de sandbox antes de ativar `ASAAS_WEBHOOK_QUEUE_ENABLED=1`. O HTTP 200 passa a indicar persistência, e a situação financeira muda após o processamento pela rotina. Para voltar ao recebimento síncrono, desligue a opção e mantenha a rotina até confirmar que os eventos já enfileirados foram processados. Antes de voltar a uma imagem anterior que desconhece a fila, confira a drenagem pelo Monitoramento do sistema e pela conciliação.

O [roteiro de capacidade e separação do banco](separacao-do-banco.md) define quando revisar a infraestrutura, o destino proposto, a validação do corte e as condições de reversão.

## Rotação de credenciais

O responsável pela infraestrutura mantém a data da última rotação e a próxima data em um inventário restrito. Revise a cada seis meses e ao trocar responsável ou suspeitar de exposição. Os papéis abaixo são os propostos para operar a rotina. As datas da última rotação precisam ser levantadas no ambiente autorizado.

| Credencial ou conjunto | Responsável e ordem de atualização |
| --- | --- |
| Supabase, banco e backup | Infraestrutura. Identifique os consumidores do projeto e trate as chaves do Auth, do API Gateway e do banco em conjunto. Atualize o `app.env`, scripts e serviços autorizados. Confira sessão, API e restauração isolada. A rotação do segredo usado em referências seladas invalida os links antigos. |
| `AUTH_SMS_HOOK_SECRET` | Infraestrutura e autenticação. Atualize a assinatura no GoTrue e no `app.env` do aplicativo. Confira um desafio no ambiente de homologação antes de finalizar a troca. |
| `CRON_SECRET` | Infraestrutura. Atualize os chamadores configurados no host do projeto e o aplicativo. Confira a próxima execução e o respectivo heartbeat. |
| `ASAAS_API_KEY` e `ASAAS_WEBHOOK_TOKEN` | Responsável financeiro e infraestrutura. Separe sandbox e produção. A chave sai do Asaas para o aplicativo. O token de webhook deve corresponder no provedor e no aplicativo. Confira uma operação controlada e seu evento em homologação. |
| Evolution, webhook de respostas e Resend | Responsável de comunicação e infraestrutura. Atualize `EVOLUTION_API_KEY`, `EVOLUTION_INBOUND_TOKEN` ou `RESEND_API_KEY` conforme o serviço afetado. Confira envio, entrega e evento autenticado em homologação. |
| OpenAI, Anthropic, Turnstile e bureau | Responsável pelas integrações. Troque a chave no serviço e no consumidor correspondente. Separe a validação por provedor, com dados sintéticos e uso autorizado. |
| `VISION_TOKEN` | Responsável pelo worker. Atualize em `app.env` e `vision.env`. Confira `/healthz` e uma requisição autenticada de homologação. [Operação da visão](../operacao-visao.md) |
| VAPID e `DEMO_LINK_SECRET` | Infraestrutura e aplicativo. Troque o par VAPID em conjunto e teste a inscrição de push. A troca invalida assinaturas baseadas na chave anterior. Confira se os links assinados de demonstração antigos passaram a ser recusados. |
| Backup externo e assinatura dos apps | Infraestrutura e responsável pela publicação. Atualize a credencial de transporte ou assinatura no cofre. Guarde a chave necessária à recuperação dos backups antigos de acordo com a retenção. Confira a cadeia de assinatura pela conta apropriada. |

## Revisão mensal de dependências

Rode em uma cópia local isolada com o lockfile. Registre versões comparadas, vulnerabilidades aplicáveis, correções e evidência de testes no STATUS. Confira cada atualização separadamente em um commit revisado.

```powershell
pnpm.cmd outdated
pnpm.cmd audit
pnpm.cmd install --frozen-lockfile
pnpm.cmd test
pnpm.cmd check
```

Atualizações do lockfile exigem uma imagem Linux nova. O empacotamento por cópia sobre a imagem antiga é restrito a versões com o mesmo lockfile. [Preparação da publicação](../../deploy/release/README.md)

## Monitoramento externo

Execute o teste de um equipamento ou serviço fora do VPS.

```powershell
node deploy/monitor-externo.mjs maintenance
node deploy/monitor-externo.mjs live
```

Use `maintenance` durante a manutenção pública e `live` após abrir os painéis. O comando verifica o site público, os logins de operador, loja e cliente, a OpenAPI, a barreira de autenticação do PostgREST e a prontidão. Durante a manutenção, a prontidão pode aparecer como inacessível externamente. O código 1 indica falha de disponibilidade.

O argumento `--notify` envia um relatório compacto de falha ao webhook HTTPS autorizado em `CREDMAIS_HEALTH_ALERT_URL`. Use `CREDMAIS_HEALTH_ALERT_TOKEN` quando o destino exigir autenticação. Ao agendar, configure o serviço externo para agrupar falhas repetidas e enviar o aviso ao responsável.

## Checklist de publicação autorizada

- [ ] Preencher ambiente, SHA, horário e responsáveis.
- [ ] Comparar o histórico de migrations do ambiente com o manifesto. Guardar a tag anterior, verificar o checksum do artefato e conferir o SHA no rótulo da imagem candidata.
- [ ] Criar e validar o backup do banco. Registrar nome, horário e checksum. Aplicar as migrations conferidas com `psql -v ON_ERROR_STOP=1 --single-transaction`.
- [ ] Verificar a imagem do mesmo SHA em contêiner isolado. Conferir assets, autenticação, isolamento da unidade e `/api/ready`.
- [ ] Validar primeiro o staging e registrar os resultados. Em produção, conferir os hosts do operador, lojista e API, o estado do contêiner, as filas e os logs.
- [ ] Se a checagem falhar, ativar a imagem anterior e validar de novo. Caso o banco também precise voltar, seguir o procedimento de restauração aprovado e preservar os eventos recebidos após o backup.

Os artefatos e o procedimento de ativação estão no [guia de publicação](../../deploy/release/README.md). Use a lista em cada publicação.

### Registro da publicação de 27/11/2026 às 22h29

- Staging e produção receberam o commit `2400f8f71bbd4781515a13e84e5ac4e8836039a2`. O manifesto registra o SHA-256 do pacote `4f0da3ae6a8a967be3c700ce92b7b9ac7934e1a7cefc460af9bff6d937ceec9b`. A mesma imagem `sha256:b1a962b5ba288800defda885fff1cd49f58be4c8692a68087cc101ca12b81c15` foi conferida em contêiner isolado e nos dois ambientes.
- A migration 477 passou em staging e produção com `ON_ERROR_STOP` e transação única. O backup de staging `pre-2400f8f71bbd-20261128T012835Z.sql.gz` passou com SHA-256 `02b83072407d9a1228a9ae0583b04880f1c9215b1685780fb6d44417e68c0768`. O backup de produção `pre-2400f8f71bbd-20261128T012933Z.sql.gz` passou com SHA-256 `464cb5a5eefd09292ca685b71493ec2114e2b4d4f1074620f776753c841e5b7d`. A versão anterior ficou na tag `crediario-boletos:rollback-pre-2400f8f71bbd`.
- Em staging, passaram sete verificações de ficha e isolamento pela aplicação. Nos dois ambientes, os contêineres e `/api/ready` responderam com saúde. Os dois logins de produção responderam 200 por acesso interno e 503 por acesso público, conforme a manutenção. O registro operacional fica em `/opt/crediario-boletos/releases/2400f8f71bbd/`.
