# Preparação local da publicação

Use o checkout limpo do commit validado. Informe o SHA completo ou abreviado do commit que corresponde à imagem de base disponível na VPS. Se o lockfile tiver mudado, será preciso preparar uma imagem Linux com as dependências novas em uma máquina de build adequada.

```powershell
py deploy/release/prepare.py --dry-run --base c0418e0 --output (Join-Path $env:TEMP 'cmp-release-plano')
```

O modo a seco produz o manifesto e o Dockerfile sem executar build, Docker ou SSH. Execute sem `--dry-run`, com `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` já configurados, para compilar, empacotar e gerar o SHA-256 do arquivo. Use um novo diretório a cada tentativa.

Num release autorizado, compare o inventário do banco com as migrations do manifesto. Envie o artefato, manifesto, Dockerfile e migrations conferidas ao diretório do release na VPS. Confira `sha256sum -c app.sha256`, extraia `app.tar.gz` e monte a imagem de cópia com a tag do manifesto e o rótulo `org.opencontainers.image.revision` apontando para o mesmo commit.

Use os scripts de verificação e ativação do release anterior como modelo, seguindo [AGENTS.md](../../AGENTS.md). Atualize a imagem, o SHA, o BUILD_ID e as expectativas do smoke. Valide em contêiner isolado. Em cada ambiente, faça backup e aplique as migrations com `ON_ERROR_STOP` e transação única antes de ativar a imagem. Primeiro valide staging. Na produção, mantenha o rollback, cheque saúde e confira os dois hosts.

Para preparar uma recuperação em host isolado, use o [roteiro de recuperação](../../docs/runbooks/recuperacao-desastre.md) com o snapshot completo e a exportação da imagem validada.
