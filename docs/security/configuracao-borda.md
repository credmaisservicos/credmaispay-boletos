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

Mantenha uma semana de observação em homologação antes de decidir quais diretivas podem passar a bloquear recursos. A cada revisão, repita os mesmos fluxos. As páginas estáticas seguem com os cabeçalhos existentes.
