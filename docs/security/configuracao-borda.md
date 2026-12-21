# Configuração de borda

## Observação de 26/11/2026

Requisições públicas HTTPS `HEAD` devolveram `Server: cloudflare` e `CF-Ray` nos três hosts. Nenhuma das respostas trouxe `Strict-Transport-Security`.

| Host e caminho | Resposta |
| --- | --- |
| `adminboletos.sejacredmais.com/entrar` | 200 |
| `crediario.sejacredmais.com/entrar` | 200 |
| `api.sejacredmais.com/` | 401 |

O [AGENTS.md](../../AGENTS.md) documenta a restrição `cloudflare-only` no Traefik. Os cabeçalhos públicos confirmam o caminho pelo Cloudflare. A lista de origens permitidas no Traefik, os limites efetivos do GoTrue, os schemas expostos pelo PostgREST e as regras do WAF seguem sem conferência da configuração ativa.

## Conferência da configuração ativa em 27/11/2026

- As rotas HTTPS do operador, da loja, da API e de staging usam `cloudflare-only`. As 22 faixas da configuração coincidem com as listas oficiais. Uma requisição HTTPS por host a partir da origem local recebeu 403 nos três casos. [Faixas IPv4](https://www.cloudflare.com/ips-v4) · [Faixas IPv6](https://www.cloudflare.com/ips-v6)
- O PostgREST ativo publica `public`, `storage` e `graphql_public`. O endpoint público da API devolveu 401 em consulta anônima.
- A imagem do Auth ativo é `supabase/gotrue:v2.186.0`. A conferência da inicialização encontrou os padrões dessa versão para limites e cabeçalho de rate limit. O teste do IP efetivo atrás dos proxies e a configuração do WAF seguem em investigação. [Configuração da versão instalada](https://github.com/supabase/auth/blob/v2.186.0/internal/conf/configuration.go) · [Limites do Auth](https://supabase.com/docs/guides/auth/rate-limits)
- O aplicativo retornou `Strict-Transport-Security: max-age=31536000` nos dois logins internos. As respostas públicas de manutenção e da API consultadas nessa rodada vieram sem esse cabeçalho.

## Conferência com o administrador da infraestrutura

- Em homologação, usar clientes sintéticos com IPs distintos para confirmar que o serviço Auth mantém limites por IP e recebe a identificação do visitante através dos proxies confiáveis. [Cabeçalhos do Cloudflare](https://developers.cloudflare.com/fundamentals/reference/http-headers/)
- Conferir em homologação que os limites por IP do Auth complementam os limites por conta do app. [Configuração do Auth auto-hospedado](https://supabase.com/docs/guides/self-hosting/auth/config)
- Conferir as regras de limite por IP para escritas em `/entrar`, `/api/cliente/entrar`, `/api/cliente/codigo` e `/api/ficha/*`. Validar em homologação com a mesma política. Avaliar bloqueios indevidos em lojas que compartilham a conexão. [Limites de requisições do Cloudflare](https://developers.cloudflare.com/waf/rate-limiting-rules/)
- A configuração local dos painéis emite HSTS nas builds de produção com duração de um ano. Na primeira publicação, conferir o cabeçalho nos hosts dos painéis. A API tem configuração própria. Se for configurada na borda, aplicar ao host da API sem ampliar a política para os demais projetos. [HSTS no Cloudflare](https://developers.cloudflare.com/ssl/edge-certificates/additional-options/http-strict-transport-security/)

## Acompanhar a política de conteúdo

Painéis e fluxos de acesso dinâmicos enviam `Content-Security-Policy-Report-Only` com um nonce por documento. O navegador permite carregar a página e aponta violações no console. Faça o smoke das jornadas de login, ficha, aceite, pagamento, câmera, anexos e painéis em homologação. Para cada violação, registre o caminho sem parâmetros, a diretiva e o tipo de recurso. Os caminhos de links com token devem ser registrados com o segmento substituído por `[token]`.

As respostas HTML com nonce enviam `Cache-Control: private, no-store, no-transform` entre as diretivas para evitar que a borda reescreva o documento ou injete scripts sem o nonce. A matriz de homologação detectou o script de ofuscação de e-mail da Cloudflare no painel do operador. Confira também se o HTML preserva o e-mail visível com a CSP ativa. [Ofuscação de e-mail na Cloudflare](https://developers.cloudflare.com/waf/tools/scrape-shield/email-address-obfuscation/)

Mantenha uma semana de observação em homologação antes de decidir quais diretivas podem passar a bloquear recursos. A cada revisão, repita os mesmos fluxos. As páginas estáticas seguem com os cabeçalhos existentes.

## Limites do Auth e HSTS em 28/11/2026

- Nesta versão auto-hospedada, o Auth aplica o limite por cabeçalho quando GOTRUE_RATE_LIMIT_HEADER está configurado. Em staging e produção, o valor ativo é CF-Connecting-IP. Os gateways Kong destes ambientes não publicam portas no host. A origem HTTPS recusa acesso direto com 403 e mantém a lista oficial de origem Cloudflare. [Código do Auth instalado](https://raw.githubusercontent.com/supabase/auth/v2.186.0/internal/api/middleware.go).
- Em staging, dois IPs reais rejeitaram primeiro uma confirmação sintética sem destinatário com 403 otp_expired. Com o limite ativo, o primeiro IP recebeu 429 over_request_rate_limit na 31ª tentativa. O segundo seguiu com 403 otp_expired e o primeiro permaneceu limitado. A sessão de operador com segundo fator continuou funcionando. Em produção, o Auth público devolveu 200 na saúde e 403 na confirmação sintética, sem disparo de mensagens.
- O Traefik 3.6.7 aplica Strict-Transport-Security com max-age=31536000 nos roteadores HTTPS dos quatro hosts. A confirmação em staging cobriu o login e a API sem chave. Em produção, os painéis responderam 503 de manutenção e a API 401 sem credenciais, todos com HSTS. O acesso direto à origem continuou com 403. [Configuração de cabeçalhos do Traefik](https://doc.traefik.io/traefik/reference/routing-configuration/http/middlewares/headers/).
- A configuração do WAF na conta do Cloudflare e a janela de observação da política de conteúdo continuam abertas. Se a gestão do Supabase regravar o override, confirme o cabeçalho no Auth em execução e reaplique somente ao serviço auth.

## Auditoria de segurança em 21/12/2026 (VPS nova)

Conferido em produção por fora (como um visitante) e por dentro (banco e servidor).

**Corrigido nesta data:**

- **Cadastro aberto no Auth.** `GOTRUE_DISABLE_SIGNUP` estava `false` e o cadastro por telefone confirmava a conta na hora. Qualquer pessoa com a chave pública podia criar uma conta e receber um JWT `authenticated`. Agora `GOTRUE_DISABLE_SIGNUP=true`: o app só cria usuários por convite do administrador, e o convite continua funcionando. Nenhuma conta foi criada pela brecha: os 13 usuários vieram de convite e todos têm vínculo.
- **Limite por IP do Auth perdido na migração de 08/12.** Voltou `GOTRUE_RATE_LIMIT_HEADER=CF-Connecting-IP`. O cabeçalho é confiável porque a origem só aceita as faixas da Cloudflare (403 no acesso direto).
- **Senha mínima de 6 no servidor.** Os formulários pediam 12, mas o Auth aceitava 6 numa chamada direta. Agora `GOTRUE_PASSWORD_MIN_LENGTH=12`. Senhas já cadastradas continuam válidas.
- **Mapa da API público.** `GET /rest/v1/` entregava o OpenAPI com as 89 rotas. Agora `PGRST_OPENAPI_MODE=disabled` (404). Não há Studio, e o app não usa essa rota.
- **Privilégios padrão do banco.** Os privilégios padrão de `postgres` em `public` davam tudo a `anon` em cada tabela nova. Três tabelas escaparam da revogação. `TRUNCATE`, `REFERENCES` e `TRIGGER`, que não passam por RLS, também estavam com `authenticated` em quatro tabelas. A migration `202612210552_harden_default_privileges.sql` revoga esses privilégios e muda os padrões. O teste `tests/db/default-privileges.sql` impede a volta.

Os arquivos de ambiente ficam em `/opt/crediario/supabase/env/` (`auth.env`, `rest.env`, cópias `.bak-20261221`). Para aplicar uma mudança, recrie só o serviço: `docker compose -p 8hecdzp8gvo3zmkrjfkaxtqb up -d --no-deps --force-recreate auth` na pasta `/data/coolify/services/8hecdzp8gvo3zmkrjfkaxtqb`.

**Conferido e sem falha:**

- **Banco:**
  - RLS em todas as tabelas expostas;
  - nenhuma política aberta a `anon`;
  - toda função `SECURITY DEFINER` com `search_path`;
  - as 85 funções públicas validam token de 32 bytes ou só leem dados públicos;
  - buckets de documentos privados e com políticas por loja e permissão.
- **Testes de invasão:**
  - injeção SQL em parâmetros de RPC sem efeito (`pg_sleep` não atrasa);
  - token chutado devolve `null`;
  - XSS refletido ausente;
  - rotas administrativas do Supabase (`/pg`, `/auth/v1/admin`) recusadas.
- **App:**
  - as 124 rotas checam sessão, papel, chave de API, assinatura de webhook ou token;
  - escrita entre sites (CSRF) recusada pelo `proxy.ts` quando a origem não é a do painel;
  - limites por origem em login, código, cadastro, ficha e identidade;
  - logs sem CPF.
- **Borda:**
  - HSTS, `X-Frame-Options`, `nosniff` e `Referrer-Policy` presentes;
  - Postgres e Kong sem porta pública.

**Pendente:**

- **SSH do servidor compartilhado:**
  - aceita senha e login de root por senha;
  - não tem fail2ban;
  - houve 4.335 tentativas de senha, todas falhas; os logins com sucesso foram todos por chave.

  A mudança afeta os outros projetos e depende do responsável pela infraestrutura.
- **Reinício pendente:** kernel e `libc` atualizados, servidor ligado há 7 semanas. Afeta todos os projetos do servidor.
- **CSP:** a política completa com nonce está só em modo `Report-Only`. Passar a bloquear exige percorrer as jornadas de login, ficha, aceite, pagamento, câmera e anexos.
- **Dependências:**
  - `unzipper` (Zip Slip) vem pelo `exceljs`, que lê em memória e não extrai para disco;
  - `semver` (ReDoS) só roda no build;
  - a atualização exige imagem base nova (revisão mensal).
