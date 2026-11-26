# Homologação CredMaisPay Boletos

O staging existente usa `staging.sejacredmais.com`, app `crediario-staging-app`, Compose `crediario_staging_app` e banco `crediario_staging-db-1` no projeto `crediario_staging`. O último release confirmado nesta sessão é `c0418e097838`, com a mesma imagem de produção e serviço Supabase separado. O procedimento abaixo também serve para recriar a homologação dentro do projeto CredMaisPay.

1. Use uma configuração Compose de app e outra de Supabase exclusivas da homologação. Use volumes próprios e conecte o app às redes de homologação e do proxy. Configure Auth, REST, Storage e o worker de visão para as redes e serviços de homologação.
2. Aponte o nome de host de homologação para a rota desse app no Traefik, atrás do Cloudflare. Configure `APP_URL`, origens de login, redirecionamentos, URLs públicas e internas do Supabase e as chaves do Supabase de homologação. Verifique também o endpoint compilado no cliente. O staging existente substitui URL e chave publicável na imagem no início do contêiner.
3. Separe o Asaas sandbox com `ASAAS_ENV=sandbox`, chave sandbox e token de webhook próprio. Registre o webhook no sandbox com a URL de homologação. Deixe e-mail, WhatsApp e push desativados até haver destinos de teste controlados. Use dados sintéticos.
4. Faça backup do banco de homologação antes de qualquer atualização. Aplique as migrations conferidas em uma transação com `psql -v ON_ERROR_STOP=1 --single-transaction`. Aponte o app para homologação e valide `/api/ready`, login, convite, RLS e webhooks. Guarde a tag anterior para rollback da imagem.
5. Use o [runner de QA](../../deploy/run-tests.sh) com os parâmetros `CREDIMAISPAY_TEST_*` descritos no cabeçalho e com um checkout do mesmo commit. O runner confere nomes de contêiner, projeto Compose e endpoints efetivos, e recusa destinos de produção. O modo `full` cria e limpa fixtures no ambiente de teste.

Execute os testes SQL primeiro no Postgres descartável conforme [STATUS](../prompts-entrega/STATUS.md). O smoke em homologação verifica o empacotamento, os serviços, as permissões e as jornadas reais do app. A homologação financeira requer uma rodada separada no Asaas sandbox e evidência de cada transição financeira.

Na primeira ativação da migração de sessão do cliente, configure `CUSTOMER_LEGACY_COOKIE_UNTIL` como o instante UTC da ativação mais 30 dias, em formato ISO 8601. Teste que uma sessão criada no release anterior continua válida durante a janela e que um novo login usa `__Host-cmp_cliente`. Depois da janela, retire a variável. Nas requisições de escrita a `/api/`, `/c/` e `/pagar/`, os testes HTTP de navegador e automação devem enviar `Origin` com o host de homologação configurado. Cron e webhooks usam autenticação própria.

Para emitir e validar links de demonstração, configure `DEMO_LINK_SECRET` próprio no servidor. Links que eram assinados com a chave do Supabase precisam ser gerados de novo após a troca.
