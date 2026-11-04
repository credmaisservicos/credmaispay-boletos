# Preparação de ambiente

Este guia prepara o sistema sem publicar no VPS. Não aplique a migration de produção antes de escolher o banco de destino e definir backup e retenção.

## 1. Variáveis do aplicativo

Copie `.env.example` para `.env.local` no desenvolvimento e preencha:

- `NEXT_PUBLIC_SUPABASE_URL`: URL pública do projeto Supabase.
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: chave publicável (ou chave anon do Supabase auto-hospedado).
- `SUPABASE_SECRET_KEY`: chave secreta somente no servidor, usada para convidar usuários e processar notificações.
- `APP_URL`: origem pública, por exemplo `https://boletos.credmaispay.com.br`.
- `ENABLE_PRODUCTION_DEMO_PREVIEW`: mantenha `false`; use `true` somente no servidor para liberar a demonstração pública dos painéis. Não use prefixo `NEXT_PUBLIC_`.
- `CRON_SECRET`: segredo aleatório longo para autorizar o cron.
- `ANTHROPIC_API_KEY` (opcional): chave da API da Anthropic para o parecer da IA nas fichas. Sem ela, o cron `/api/cron/analise-ia` não roda e nada muda na análise.
- `ECREDPRO_API_KEY` (opcional): chave da API ecredpro (cred-pro.com) para as consultas de crédito da loja e da análise. `cpk_test_...` usa o sandbox (dados fictícios, sem cobrança). Sem ela, as telas mostram "Consulta indisponível", nada é debitado e o cron `/api/cron/bureau` não roda.
- `RESEND_API_KEY` e `RESEND_FROM_EMAIL`: envio de lembretes por e-mail.
- `EVOLUTION_API_URL`, `EVOLUTION_API_KEY` e `EVOLUTION_INSTANCE`: envio por WhatsApp.
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` e `VAPID_SUBJECT` (opcionais): avisos no celular (Web Push) nos três painéis, mesmo com o app fechado. Gere o par com `npx web-push generate-vapid-keys`; `VAPID_SUBJECT` padrão `mailto:contato@sejacredmais.com`. Sem as chaves, o botão "Ativar avisos no celular" some e nada é enviado. Trocar as chaves invalida os aparelhos já ativados (cada um ativa de novo).

Não use prefixo `NEXT_PUBLIC_` em nenhuma chave secreta.

## 2. Supabase e migration

1. Prepare Postgres, Auth, Storage e Realtime no Supabase auto-hospedado.
2. Faça backup antes de executar as migrations em ordem: `202610310001_initial.sql`, `202610310002_store_billing_profile.sql` e `202610310003_payment_frequencies.sql`.
3. A migration inicial cria as tabelas, ativa RLS, cria o bucket privado `application-documents` e publica `applications` e `user_notifications` no Realtime. A migration de frequências habilita mensal, semanal e quinzenal, preserva preços históricos e libera às lojas a leitura dos percentuais padrão.
4. Configure o Site URL para `https://boletos.credmaispay.com.br` e permita o callback `https://boletos.credmaispay.com.br/auth/confirm` em Auth → URL Configuration.
5. Confirme que o proxy/WebSocket do Realtime está acessível pela aplicação.

## 3. Primeiro operador

Crie o primeiro usuário no Supabase Auth Dashboard. Copie o UUID do usuário e associe o papel de operador pelo SQL Editor:

```sql
insert into public.user_memberships (user_id, store_id, role, active)
values ('UUID_DO_USUARIO', null, 'operator', true);
```

Depois entre no aplicativo como esse usuário. Operadores podem cadastrar lojas, convidar responsáveis e funcionários, configurar o percentual padrão e analisar pedidos.

## 4. Convites e senha

O aplicativo usa a chave secreta no servidor para enviar convites pelo Supabase Auth. Configure SMTP do Auth com Resend antes de convidar a equipe. Na mensagem do template **Invite user**, use um link que passe o token hash para a aplicação:

```html
<a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite">Aceitar convite</a>
```

O callback confirma o convite e leva a pessoa a `/definir-senha`. O URL do aplicativo precisa constar na lista de redirect URLs do Supabase.

## 5. Acréscimo financeiro

Os percentuais padrão são 12,99% mensal, 9,99% semanal e 8,99% quinzenal. O operador pode ajustar a taxa em cada análise. A taxa é calculada sobre o valor integral aprovado em cada parcela; a entrada reduz o principal, mas não a base da taxa:

```text
principal parcelado = valor aprovado - entrada
taxa por parcela = arredondar(valor aprovado × taxa da frequência)
total das parcelas = principal parcelado + (taxa por parcela × quantidade de parcelas)
```

Exemplo: R$ 1.000,00 em 10 parcelas mensais a 12,99% resulta em 10 × R$ 229,90 (R$ 2.299,00 no total). A decisão guarda uma cópia da taxa, da frequência e do total aprovados. As parcelas somam exatamente o total; eventuais centavos de divisão são distribuídos entre elas. Frequência semanal avança 7 dias; quinzenal, 15 dias.

## 6. Resend e Evolution API

- No Resend, verifique o domínio remetente e configure `RESEND_FROM_EMAIL` no formato aceito pelo provedor.
- No Evolution API, conecte a instância do WhatsApp e configure a URL interna acessível pelo servidor do app.
- O app usa `POST /message/sendText/{instance}` com o cabeçalho `apikey`.
- O sistema só envia quando a parcela estiver emitida, o link do boleto usar HTTPS, o vencimento chegar e o cron executar.

## 7. Cron de notificações

Agende o POST abaixo a cada minuto no VPS. Mantenha `CRON_SECRET` em arquivo de ambiente protegido pelo sistema e não o grave no repositório nem em logs públicos.

```text
POST https://boletos.credmaispay.com.br/api/cron/notificacoes
Authorization: Bearer <CRON_SECRET>
```

O worker processa até 25 eventos por execução e registra o resultado. Falhas ficam na tela **Cobranças** do operador, onde podem ser reagendadas manualmente. Se o processo parar durante um envio, o resultado fica marcado como desconhecido e não é repetido automaticamente para evitar cobrança duplicada.

## 8. Banco CredMaisPay: entrada, baixa e repasses

1. Aplique as migrations `202610310004` a `202610310008` no ambiente correto (com backup antes, em produção). A `0007` adiciona baixa manual, equipe da loja e a régua de atraso; ela troca a restrição única de `notification_jobs` e recria `claim_due_notification_jobs`, então publique o app e a migration juntos. A `0008` adiciona cancelamentos e as funções de resumo (`billing_summary`, `payout_summary`, `operator_dashboard`); os totais das telas dependem delas porque a API limita cada resposta a `max_rows` linhas.
2. Defina `CREDMAISPAY_BANK_ENV`, `CREDMAISPAY_BANK_API_KEY` e `CREDMAISPAY_BANK_WEBHOOK_SECRET` no ambiente do servidor. Teste primeiro com `sandbox` e chave `sk_sbx_`. A documentação do banco diverge sobre `sk_test_`; o sistema não aceita esse prefixo.
3. No painel do banco, cadastre o webhook `POST https://boletos.credmaispay.com.br/api/webhooks/credmaispay` com os eventos `charge.paid`, `transfer.completed`, `pix.payout.completed` e `pix.payout.failed`.
4. Agende o cron de repasses a cada minuto, com o mesmo `CRON_SECRET`:

```text
POST https://boletos.credmaispay.com.br/api/cron/repasses
Authorization: Bearer <CRON_SECRET>
```

5. Para cada loja, o operador cadastra a conta de recebimento em **Lojas → loja → Conta de recebimento dos repasses**.

Emissão de boleto pela API: a rota `POST /v1/boleto/charges` só aparece no checklist de sandbox do banco, sem vencimento, multa, juros, PDF ou cancelamento documentados. Até o banco confirmar, o operador ou a loja registra o link HTTPS e a linha digitável do boleto emitido. Uma parcela registrada assim não tem id de cobrança e não recebe baixa automática.

## 9. Endereços em produção

- `adminboletos.sejacredmais.com`: painel do operador. `crediario.sejacredmais.com`: painel das lojas. Os dois apontam para o mesmo serviço; defina `ADMIN_HOST` e `STORE_HOST` no app.
- Cada endereço tem a própria sessão. Quem abre a área do outro painel é redirecionado ao endereço correto e entra lá.
- `api.sejacredmais.com`: API do Supabase (Kong) do projeto `crediario`. Com o proxy do Cloudflare ligado, use SSL/TLS "Full" (depois "Full (strict)"); o Cloudflare repassa WebSocket e aceita uploads de até 100 MB.
- Convites de usuários de loja abrem em `STORE_HOST`. Webhook do banco e crons podem usar qualquer um dos dois endereços; use `adminboletos`.
- A página de entrada oferece a demonstração de loja em `STORE_HOST` e de operador em `ADMIN_HOST`, somente quando `ENABLE_PRODUCTION_DEMO_PREVIEW=true` estiver definido no servidor.
- A imagem é compilada pelo GitHub Actions (`.github/workflows/docker.yml`) com as variáveis de repositório `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, e publicada em `ghcr.io/credmaisservicos/credmaispay-boletos`. Não compile na VPS.

## 10. Antes de produção

- Especificar VPS, sistema operacional, CPU, memória, disco, proxy e TLS.
- Confirmar com o banco CredMaisPay a emissão de boleto por API (campos, PDF, cancelamento) e o prefixo de chave do sandbox.
- Definir retenção, descarte e acesso aos documentos do cliente.
- Contratar/configurar o produto empresarial Serasa se a consulta de CPF entrar no escopo.
- Preparar backup restaurável de Postgres e Storage.
- Configurar limites, monitoramento e rotação das chaves.

## 11. Produção atual (VPS 72.62.138.208, projeto Easypanel `crediario`)

- **Supabase**: serviço `supabase` do projeto `crediario` (containers `crediario_supabase-*`). A configuração do Auth fica em `/etc/easypanel/projects/crediario/supabase/code/supabase/code/.env` e os modelos de e-mail em `docker-compose.override.yml` do mesmo diretório. Se o Supabase for reimplantado pelo Easypanel, confira se esses dois arquivos continuam com: `SITE_URL`, `ADDITIONAL_REDIRECT_URLS`, `API_EXTERNAL_URL`, `DISABLE_SIGNUP=true`, SMTP do Resend e `GOTRUE_MAILER_TEMPLATES_*`.
- **App**: `/opt/crediario-boletos` (Docker Compose `crediario_boletos`, container `crediario-boletos-app`, redes `easypanel` e `crediario_supabase_default`, limite de 512 MB). Segredos em `app.env` (permissão 600). No servidor, as chamadas ao Supabase vão pela rede Docker: `SUPABASE_INTERNAL_URL` (Kong), e, se definidos, `SUPABASE_REST_INTERNAL_URL=http://crediario_supabase-rest-1:3000` e `SUPABASE_AUTH_INTERNAL_URL=http://crediario_supabase-auth-1:9999` vão direto ao PostgREST e ao Auth, sem o Kong (as chaves precisam ser JWT; o PostgREST e o Auth conferem o token).
- **Rotas**: `/etc/easypanel/traefik/config/crediario.yaml` (`api`, `adminboletos` e `crediario.sejacredmais.com`, certificados Let's Encrypt).
- **Crons**: `/etc/cron.d/crediario-boletos` executa `/opt/crediario-boletos/cron.sh` a cada minuto. Repasses só rodam quando `CREDMAISPAY_BANK_API_KEY` existir em `app.env`. Falhas em `/var/log/crediario-cron.log`.
- **WhatsApp**: instância `crediario` na Evolution do projeto.
- **Backups**: `/root/crediario-backups` (banco antes das migrations e arquivos alterados).

### Atualizar o app

O GitHub Actions testa e publica a imagem privada no GHCR e guarda por um dia uma cópia para instalação no VPS. O VPS não possui credencial do GHCR; por isso, instale a imagem do artefato da mesma execução do workflow. Não execute o `deploy.sh` atual para compilar: ele ainda tenta criar a imagem no próprio VPS.

1. Aguarde o workflow `Build and publish image` terminar com sucesso para o commit que será instalado.
2. Baixe o artefato `credmaispay-boletos-<SHA>` com `gh run download`, usando o ID dessa execução, e copie o arquivo `credmaispay-boletos-<SHA>.tar.gz` para `/tmp` no alias SSH `credmais-vps`.
3. No VPS, preserve a imagem atual com uma tag de rollback, carregue o arquivo com `gzip -dc <arquivo> | docker load`, marque `ghcr.io/credmaisservicos/credmaispay-boletos:<SHA>` como `crediario-boletos:latest` e execute `docker compose up -d --no-build` em `/opt/crediario-boletos`.
4. Confira o app e os testes pós-publicação antes de remover o arquivo temporário e a tag de rollback.

O artefato é privado e expira em um dia. Nunca publique a imagem nem grave tokens do GHCR no VPS. Mantenha `app.env` com permissão `600` e faça backup antes de alterar variáveis de produção.

### Demonstração pública, somente leitura

Para liberar uma apresentação nos dois endereços de produção, defina `ENABLE_PRODUCTION_DEMO_PREVIEW=true` no arquivo `/opt/crediario-boletos/app.env` e reinicie o app pelo procedimento acima. Os atalhos aparecem na página de entrada e direcionam para a loja fictícia ou para o operador fictício no host correto. Cada sessão usa cookie host-only, expira após duas horas sem atividade e exibe uma faixa de demonstração.

Link de demonstração para uma loja: em Operador > Link de demonstração, gere um link assinado (1, 3 ou 7 dias) e envie. Ele abre só o painel da loja, somente leitura, naquele navegador, sem precisar ligar a flag. A assinatura usa `DEMO_LINK_SECRET` (ou, sem ela, uma chave derivada de `SUPABASE_SECRET_KEY`); trocar `DEMO_LINK_SECRET` invalida todos os links já enviados.

Os registros vêm apenas de `src/lib/preview/fixtures.ts`, em memória. Não crie contas, clientes ou documentos de demonstração no Supabase. O proxy bloqueia gravações, APIs e rotas do cliente; não são enviados e-mails ou mensagens, nem emitidos boletos ou repasses. Para encerrar a apresentação, remova a variável ou volte para `false` em `app.env` e reinicie o app. A flag fica desligada por padrão.

Verifique `/entrar` em `https://adminboletos.sejacredmais.com` e em `https://crediario.sejacredmais.com`; os dois atalhos devem abrir seus respectivos painéis com dados fictícios e o aviso de somente leitura. A publicação da aplicação deve continuar vindo da imagem gerada pelo GitHub Actions, sem compilar na VPS.

Parecer da IA: `ANTHROPIC_API_KEY` e/ou `OPENAI_API_KEY` em `app.env`. `AI_REVIEW_MODEL` escolhe o modelo (padrão `claude-opus-5-5`; nomes `gpt-...` usam a OpenAI). `AI_REVIEW_FALLBACK_MODEL` é tentado quando o primeiro falha ou não dá parecer utilizável (produção: `gpt-6-luna` com `claude-haiku-5-5` de reserva). O cron `/api/cron/analise-ia` aceita `{"model": "..."}` no corpo, com o mesmo segredo, para comparar modelos com dados de teste.

Migrations novas: copie para o servidor e aplique com `psql -v ON_ERROR_STOP=1 --single-transaction` no container `crediario_supabase-db-1`, depois de um `pg_dumpall` de backup. Registre o arquivo em `/root/crediario-deploy/applied.txt`.
