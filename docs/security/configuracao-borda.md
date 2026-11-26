# Configuração de borda

## Observação de 26/11/2026

Requisições públicas HTTPS `HEAD` devolveram `Server: cloudflare` e `CF-Ray` nos três hosts. Nenhuma das respostas trouxe `Strict-Transport-Security`.

| Host e caminho | Resposta |
| --- | --- |
| `adminboletos.sejacredmais.com/entrar` | 200 |
| `crediario.sejacredmais.com/entrar` | 200 |
| `api.sejacredmais.com/` | 401 |

O [AGENTS.md](../../AGENTS.md) documenta a restrição `cloudflare-only` no Traefik. Os cabeçalhos públicos confirmam o caminho pelo Cloudflare. A lista de origens permitidas no Traefik, os limites efetivos do GoTrue, os schemas expostos pelo PostgREST e as regras do WAF seguem sem conferência da configuração ativa.

## Conferência com o administrador da infraestrutura

- Confirmar que as rotas da loja, do operador e da API usam `cloudflare-only` e as faixas publicadas pelo Cloudflare. Em homologação, usar clientes sintéticos com IPs distintos para confirmar que o serviço Auth mantém limites por IP e recebe a identificação do visitante através dos proxies confiáveis. [Cabeçalhos do Cloudflare](https://developers.cloudflare.com/fundamentals/reference/http-headers/)
- Registrar apenas os valores efetivos de `GOTRUE_RATE_LIMIT_*` e os schemas em `PGRST_DB_SCHEMAS`. Conferir que `private` fica fora da API e que os limites por IP do Auth complementam os limites por conta do app. [Configuração do Auth auto-hospedado](https://supabase.com/docs/guides/self-hosting/auth/config)
- Conferir as regras de limite por IP para escritas em `/entrar`, `/api/cliente/entrar`, `/api/cliente/codigo` e `/api/ficha/*`. Validar em homologação com a mesma política. Avaliar bloqueios indevidos em lojas que compartilham a conexão. [Limites de requisições do Cloudflare](https://developers.cloudflare.com/waf/rate-limiting-rules/)
- A configuração local dos painéis emite HSTS nas builds de produção com duração de um ano. Na primeira publicação, conferir o cabeçalho nos hosts dos painéis. A API tem configuração própria. Se for configurada na borda, aplicar ao host da API sem ampliar a política para os demais projetos. [HSTS no Cloudflare](https://developers.cloudflare.com/ssl/edge-certificates/additional-options/http-strict-transport-security/)

## Acompanhar a política de conteúdo

Painéis e fluxos de acesso dinâmicos enviam `Content-Security-Policy-Report-Only` com um nonce por documento. O navegador permite carregar a página e aponta violações no console. Faça o smoke das jornadas de login, ficha, aceite, pagamento, câmera, anexos e painéis em homologação. Para cada violação, registre o caminho sem parâmetros, a diretiva e o tipo de recurso. Os caminhos de links com token devem ser registrados com o segmento substituído por `[token]`.

Mantenha uma semana de observação em homologação antes de decidir quais diretivas podem passar a bloquear recursos. A cada revisão, repita os mesmos fluxos. As páginas estáticas seguem com os cabeçalhos existentes.
