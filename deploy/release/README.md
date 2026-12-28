# Preparação local da publicação

Use o checkout limpo do commit validado. Informe em `--base` o SHA completo ou abreviado do commit publicado. O plano de migrations parte desse commit. Por padrão, o Dockerfile de cópia também usa a imagem desse commit.

Se a imagem de produção perdeu o rótulo Git durante uma migração de plataforma, só aceite a transição após confirmar o digest exato da imagem ativa e que seu `BUILD_ID` corresponde ao manifesto de uma release conhecida. Para essa única transição, informe `--legacy-production-revision` (igual a `--base`), `--legacy-production-image`, `--legacy-production-build-id` e `--legacy-production-manifest` com uma cópia do `manifest.json` arquivado desse release. A preparação confere revisão, nome da imagem e BUILD_ID e fixa o SHA-256 do manifesto; a ativação compara esse hash com o arquivo arquivado no servidor, inclusive durante a preparação do rollback. Se o staging já estiver em um commit posterior ao baseline de produção, informe `--staging-previous` com a revisão exata da imagem ativa. A preparação confirma que esse commit está entre `--base` e o candidato; a ativação exige a revisão exata no staging. Sem esses campos, as verificações continuam exigindo a revisão de base normal.

```powershell
py deploy/release/prepare.py --dry-run --base c0418e0 --output (Join-Path $env:TEMP 'cmp-release-plano')
```

Uma imagem Linux mais antiga pode fornecer o runtime quando os arquivos de dependências, o Dockerfile, o rastreamento do Next.js e os documentos de contrato forem os mesmos do candidato. Informe o commit da imagem em `--runtime-base`. Ele precisa ser ancestral de `--base` e estar disponível na VPS com o rótulo de revisão correspondente. Reutilizar uma imagem mais antiga compatível evita acumular as camadas das publicações intermediárias. Se a configuração ou as dependências do runtime mudarem, prepare uma imagem Linux compatível na máquina de build adequada.

O modo a seco produz o manifesto e o Dockerfile sem executar build, Docker ou SSH. Execute sem `--dry-run`, com `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `PUBLIC_SITE_URL` e `PUBLIC_API_URL` configurados para produção, para compilar, empacotar e gerar o SHA-256 do arquivo. Use um novo diretório a cada tentativa.

Num release autorizado, compare o inventário do banco com as migrations do manifesto. Envie o artefato, manifesto, Dockerfile e migrations conferidas ao diretório do release na VPS. Confira `sha256sum -c app.sha256`, extraia `app.tar.gz` e monte a imagem de cópia com a tag do manifesto e o rótulo `org.opencontainers.image.revision` apontando para o mesmo commit.

Envie também `common.sh`, `verify-candidate.sh`, `apply-migrations.sh`, `activate.sh`, `rollback_oci.py` e `cron-pause.sh` do mesmo commit para `/opt/crediario/releases/<sha de 12 caracteres>`. Em produção, esses comandos encontram app e banco pelos UUIDs/labels do Coolify e ativam a imagem pelo Compose do recurso Crediario. A VPS atual não tem staging separado. O cron e os backups já estão instalados em `/opt/crediario`; não substitua esses scripts sem conferir os caminhos e serviços da topologia atual. O verificador confere o manifesto, o hash, a imagem e o BUILD_ID. Também confere a revisão e a arquitetura da imagem de runtime e a sequência de camadas herdadas pelo candidato. Com uma base de runtime anterior, compara os módulos Linux e os documentos incluídos no runtime com a versão publicada. Ele valida autenticação, assets e prévias em contêineres temporários.

Durante a manutenção de fim de ano, as checagens aceitam a tela `SISTEMA EM MANUTENÇÃO` nos hosts públicos, validam `/recesso` no candidato e adiam as prévias de demonstração até o encerramento da janela.

```bash
bash "$release/verify-candidate.sh" "$release"
bash "$release/activate.sh" --check production "$release"
bash "$release/activate.sh" production "$release"
```

Se os hosts públicos do candidato forem diferentes dos que estão ativos, passe `ADMIN_HOST`, `ADMIN_HOST_ALIASES`, `STORE_HOST`, `STORE_HOST_ALIASES`, `CUSTOMER_HOST`, `APP_URL`, `PUBLIC_SITE_URL`, `PUBLIC_API_URL` e `NEXT_PUBLIC_SUPABASE_URL` no ambiente do comando `verify-candidate.sh`. O verificador valida hosts e URLs, testa os logins novos e antigos, o site na raiz e o portal do cliente no contêiner isolado; as chaves continuam sendo copiadas do app ativo.

## Pacote incremental

Quando a imagem publicada veio deste fluxo local e o pacote completo daquela versão está disponível, use a imagem publicada como base da montagem incremental. Informe o diretório local com o manifesto e o `app.tar.gz` anteriores, e o digest da imagem publicada no Docker. O modo incremental herda a versão publicada em `--base`. As dependências e os arquivos rastreados devem continuar compatíveis com essa versão.

```powershell
py deploy/release/prepare.py --base $publicado --overlay-from $pacoteAnterior --overlay-image $digestPublicado --output $novoPacote
```

Guarde localmente o `app.tar.gz` completo e seu manifesto para poder montar novos pacotes. Envie `app.overlay.tar.gz`, `app.sha256`, `manifest.json`, `Dockerfile`, `.dockerignore`, os scripts de release e `verify-overlay.cjs`. Confira `sha256sum -c app.sha256` e se o ID da imagem-base local coincide com `baseImage`. No diretório do release, monte a imagem com `docker build --pull=false --network=none`, o rótulo da revisão e a tag do manifesto. Use o BuildKit (`DOCKER_BUILDKIT=1`): o construtor clássico ignora o `--chown` do `ADD` ao extrair o pacote incremental e o verificador recusa os arquivos como `root`. O Dockerfile incorpora o pacote incremental direto, sem descompactar o pacote completo na VPS. Os Dockerfiles gerados levam o rótulo `coolify.managed=true`: a limpeza diária do Coolify (00:00, `force_docker_cleanup`) apaga toda imagem sem ele, inclusive a que está em uso, e no image store do containerd a imagem some com a última tag. Imagens sem o rótulo, como as restauradas de `rollback-image-*.tar.gz`, voltam a ser apagadas na limpeza seguinte; o `activate.sh` as recarrega do arquivo quando precisa.

O verificador confere o digest e as camadas da base publicada, a configuração de execução e a árvore da aplicação contra o build completo. A homologação e os backups seguem o fluxo abaixo. Use a montagem completa se os aliases Linux mudarem ou se faltar um pacote-base verificável.

## Validação e ativação

Para releases com migration, confira o plano e aplique antes da ativação. Onde houver staging separado, homologue primeiro. Na VPS Hostinger srv2076854, sem staging provisionado, exija validação isolada do candidato e autorização explícita de produção registrada em `production-approved.txt` (digest SHA-256 da imagem candidata).

```bash
bash "$release/apply-migrations.sh" --plan production "$release"
bash "$release/cron-pause.sh" production pause
# Registre o digest após validar o candidato isoladamente e autorizar a produção.
printf "%s\n" "$digest" > "$release/production-approved.txt"
bash "$release/apply-migrations.sh" production "$release"
bash "$release/activate.sh" --check production "$release"
bash "$release/activate.sh" production "$release"
bash "$release/cron-pause.sh" production resume
```

O aplicador confere os hashes do manifesto e do registro no banco. Ele cria e verifica o backup, aplica cada arquivo e grava seu registro na mesma transação. A primeira falha interrompe a rodada. A lista final fica em `db-applied-<ambiente>.sha256`. Para retomar a execução após uma falha, confira o log indicado. A execução seguinte pula arquivos já registrados com o mesmo hash. Aplique a mesma sequência com `production` quando o release incluir migrations. Sem migrations, basta verificar e ativar conforme o exemplo anterior.

Na VPS sem staging, depois de validar o candidato e receber autorização explícita para produção, grave o digest em `production-approved.txt`. O aplicador e a ativação exigem que o arquivo corresponda ao candidato validado. Em ambientes com staging, mantenha o fluxo de homologação e aprovação.

```bash
bash "$release/activate.sh" --check production "$release"
bash "$release/activate.sh" production "$release"
```

`--check` consulta a imagem, os registros e os endpoints antes de ativar. A ativação guarda a imagem anterior em um arquivo com SHA-256 dentro do release. Staging e produção reutilizam o arquivo quando o digest anterior coincide. Se as verificações falharem depois da troca, a ativação recupera a imagem anterior e confere o app.

Durante a manutenção de fim de ano até `2027-01-02T03:00:00Z`, o preflight de produção aceita a OpenAPI de parceiros somente quando retorna HTTP 503 com `system_maintenance`. Depois do prazo, a resposta precisa voltar a HTTP 200 com OpenAPI 3.1.0; os endpoints Supabase continuam verificados separadamente.

Para usar o rollback compacto no Docker com armazenamento OCI, crie `rollback-basis.txt` na raiz `/opt/crediario/releases`. A única linha contém o caminho relativo de um arquivo de reversão completo, no formato `<sha-do-release>/rollback-image-<digest>.tar.gz`. Confira o `.sha256` antes de selecionar a base e retenha o arquivo e o checksum enquanto qualquer cópia compacta depender deles. Cada cópia fixa o caminho e o hash da base utilizados. Os arquivos completos existentes continuam aceitos, e releases sem essa configuração usam o formato completo.

A ativação confere a reconstrução antes de substituir o contêiner. A cópia compacta fica em `rollback-image-<digest>.oci/`. Para repetir a verificação, use `python3 -I "$release/rollback_oci.py" restore "$release" sha256:<digest> >/dev/null`. A rotação de `rollback-basis.txt` afeta apenas novas cópias.

Para recriar a tag de rollback a partir do arquivo, execute `bash "$release/activate.sh" --restore-image production "$release"`. O comando deixa a imagem pronta para o procedimento de rollback. Registre a publicação em [docs/release/registro](../../docs/release/registro/modelo.md).

Para preparar uma recuperação em host isolado, use o [roteiro de recuperação](../../docs/runbooks/recuperacao-desastre.md) com o snapshot completo e a exportação da imagem validada.

Depois de cada ativação em produção, `activate.sh` mantém em `/opt/crediario/releases` só as 15 pastas mais recentes, a atual e a apontada por `rollback-basis.txt`.

## Domínios CredCompras

A página institucional e as áreas do produto compartilham o app Next.js. O domínio raiz `credcompras.com` serve o site institucional; a aplicação redireciona os caminhos de operador, loja e cliente para seus hosts próprios. O host `api.credcompras.com` atende o Supabase no gateway existente e encaminha `/api/v1/*` para a API de parceiros no app.

Configuração de produção no app:

- `PUBLIC_SITE_URL=https://credcompras.com`
- `PUBLIC_API_URL=https://api.credcompras.com`
- `APP_URL=https://loja.credcompras.com`
- `ADMIN_HOST=admin.credcompras.com`, `STORE_HOST=loja.credcompras.com`, `CUSTOMER_HOST=cliente.credcompras.com`
- `ADMIN_HOST_ALIASES=adminboletos.sejacredmais.com`, `STORE_HOST_ALIASES=crediario.sejacredmais.com`
- `NEXT_PUBLIC_SUPABASE_URL=https://api.credcompras.com`

Antes da virada, mova o sandbox para `qa.credcompras.com`, `qa-admin.credcompras.com`, `qa-loja.credcompras.com`, `qa-cliente.credcompras.com` e `qa-api.credcompras.com`; esses registros apontam a `179.197.233.78` com proxy desligado. Os registros `@`, `admin`, `loja`, `cliente` e `api` de produção apontam a `200.141.19.239` com proxy Cloudflare ligado. Preserve `www`, MX, SPF, DMARC e quaisquer outros registros que não sejam de origem web.

Na VPS, configure os routers dos hosts novos pela rede `crediario_edge`, com middleware `crediario-allow` e HSTS. Em `api.credcompras.com`, crie um router de prioridade maior para `Host(...) && PathPrefix('/api/v1')` apontando ao app; o router geral continua apontando ao Kong. Mantenha as rotas antigas de `sejacredmais.com` no mesmo serviço.

Inclua os hosts web novos e aliases nos redirecionamentos permitidos do Supabase Auth. O widget Turnstile deve aceitar os hosts de operador, loja e cliente novos e os antigos enquanto ativos. Confira login, MFA, recuperação de senha, passkeys, OpenAPI, `/rest/v1/` anônimo (401), site, sitemap e aliases. Passkeys existentes continuam vinculadas ao host antigo; no novo host o cliente entra por código e cadastra outra.

Confira também `/.well-known/assetlinks.json` e os certificados dos pacotes Android antes da distribuição assinada. Gere a atualização mantendo IDs e certificados existentes e homologue os retornos em aparelho real. Consulte [instalação Android](../../apps/android/README.md).

## Retenção

`prune-releases.sh` mantém os 6 releases mais recentes em `/opt/crediario/releases` e as tags `release-*` e `rollback-pre-*` deles. Nunca remove a imagem do contêiner em uso nem `crediario-boletos:latest`. Sem `--apply`, só lista o que removeria. Use `--keep N` para mudar a quantidade (mínimo 3).
