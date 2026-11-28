# Preparação local da publicação

Use o checkout limpo do commit validado. Informe o SHA completo ou abreviado do commit que corresponde à imagem de base disponível na VPS. Se o lockfile tiver mudado, será preciso preparar uma imagem Linux com as dependências novas em uma máquina de build adequada.

```powershell
py deploy/release/prepare.py --dry-run --base c0418e0 --output (Join-Path $env:TEMP 'cmp-release-plano')
```

O modo a seco produz o manifesto e o Dockerfile sem executar build, Docker ou SSH. Execute sem `--dry-run`, com `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` já configurados, para compilar, empacotar e gerar o SHA-256 do arquivo. Use um novo diretório a cada tentativa.

Num release autorizado, compare o inventário do banco com as migrations do manifesto. Envie o artefato, manifesto, Dockerfile e migrations conferidas ao diretório do release na VPS. Confira `sha256sum -c app.sha256`, extraia `app.tar.gz` e monte a imagem de cópia com a tag do manifesto e o rótulo `org.opencontainers.image.revision` apontando para o mesmo commit.

Envie também `common.sh`, `verify-candidate.sh` e `activate.sh` do mesmo commit para `/opt/crediario-boletos/releases/<sha de 12 caracteres>`. Os scripts recebem o diretório do pacote. O verificador confere o manifesto, o hash, a imagem e o BUILD_ID. Ele valida autenticação, assets e prévias em contêineres temporários.

```bash
bash "$release/verify-candidate.sh" "$release"
bash "$release/activate.sh" --check staging "$release"
bash "$release/activate.sh" staging "$release"
```

Para releases com migration, antes da ativação de cada ambiente, faça e confira o backup. Salve o caminho do backup em `db-backup-<ambiente>.txt` e o checksum do backup no arquivo `.sha256` ao lado dele. Depois de aplicar as migrations com `ON_ERROR_STOP` e transação única, grave `db-applied-<ambiente>.sha256` no diretório do release com a lista do manifesto, na ordem original e com os nomes dos arquivos. Sem migration, a ativação cria e verifica o backup do banco.

Execute a homologação do release em staging. Após aprovação, grave o digest de `activated-staging.txt` em `staging-smoke-verified.txt`. Só então execute:

```bash
bash "$release/activate.sh" --check production "$release"
bash "$release/activate.sh" production "$release"
```

`--check` consulta a imagem, os registros e os endpoints antes de ativar. A ativação preserva a imagem anterior e restaura o app se as verificações falharem depois da troca. Registre a publicação em [docs/release/registro](../../docs/release/registro/modelo.md).

Para preparar uma recuperação em host isolado, use o [roteiro de recuperação](../../docs/runbooks/recuperacao-desastre.md) com o snapshot completo e a exportação da imagem validada.
