# Recuperação do CredMaisPay em host isolado

## Preparar o pacote offline

Use um host dedicado, com rede e volumes isolados, e um diretório privado para a preparação. O ensaio usa dados sintéticos, contas próprias e integrações externas desabilitadas. Uma recuperação real usa apenas a cópia e as credenciais autorizadas para o incidente.

1. Reúna um snapshot produzido por [backup.sh](../../deploy/backup.sh), com `COMPLETE` e `SHA256SUMS`. Para a cópia externa, siga a conferência e a abertura no [roteiro de backup criptografado](backup-externo.md).
2. Reúna a exportação completa das imagens Linux validadas do app, do worker e dos serviços do Supabase listados no snapshot. Confirme o SHA-256 da exportação pelo recibo aprovado. O pacote gerado por `deploy/release/prepare.py` é um conjunto de arquivos para uma imagem de base e exige a imagem completa do release para uma instalação em host vazio. [Carregamento de imagens pelo Docker](https://docs.docker.com/reference/cli/docker/image/load/)
3. Obtenha pelo canal privado autorizado o `vision.env` correspondente ao `app.env` do snapshot. O backup atual inclui `app.env` no arquivo de configuração do app. O token do worker precisa ser o mesmo nos dois arquivos.

Execute com Python 3.11 ou posterior. Informe as tags que constam nos recibos do app e do worker, o SHA-256 em hexadecimal minúsculo e um destino novo dentro de um diretório já existente.

```bash
python3 deploy/release/prepare_recovery.py \
  --snapshot "$recovery_snapshot" \
  --images "$recovery_images" \
  --images-sha256 "$recovery_images_sha256" \
  --app-image "$recovery_app_image" \
  --vision-tag "$recovery_vision_commit" \
  --vision-env "$recovery_vision_env" \
  --output "$recovery_workspace"
```

O preparador verifica os hashes, o marcador de restauração, as configurações encontradas pelo inventário do Supabase e as tags de imagem presentes na exportação. Ele confere os campos obrigatórios do app e o token do worker sem exibir os valores. O diretório final é publicado em uma única renomeação depois da validação dos arquivos copiados. Uma execução com os mesmos insumos verifica o diretório existente e preserva seus arquivos. Para outros insumos, escolha um destino novo.

| Caminho preparado | Conteúdo |
| --- | --- |
| `app/` | Compose, env privado e scripts de cron e backup do snapshot |
| `vision/` | Compose versionado, tag validada e env privado |
| `snapshot/` | Dump, Storage, arquivos de configuração, checksums e marcador |
| `images.tar` | Exportação verificada das imagens |
| `inventory.json` | Tags esperadas e conjuntos de arquivos Compose do Supabase na ordem capturada |

Os arquivos do pacote podem conter credenciais e dados de recuperação. Use o diretório em armazenamento protegido e faça os ajustes de execução em uma cópia de trabalho separada.

## Conferir e ativar no host de recuperação

1. Verifique a versão e a arquitetura das imagens em um Docker Engine dedicado antes de iniciar o Compose. Carregue a exportação com `docker image load --input "$recovery_workspace/images.tar"` e compare a identidade de cada imagem com os recibos. [Carregamento de imagens pelo Docker](https://docs.docker.com/reference/cli/docker/image/load/)
2. Na cópia de trabalho, restaure os arquivos do Supabase conforme a ordem em `inventory.json` e confirme todas as referências a volumes, inicialização do Postgres, `env_file`, credenciais, redes, portas, proxy e TLS. Use `docker compose config --quiet` para conferir cada composição usando os arquivos e o ambiente correspondentes. Restrinja o acesso e use os endereços do destino isolado, mantendo a URL pública compilada do app coerente com a do Supabase. Revise as URLs de Auth, callback, convite e recuperação. [Configuração do Compose](https://docs.docker.com/reference/cli/docker/compose/config) [Supabase com Docker](https://supabase.com/docs/guides/self-hosting/docker)
3. Recomponha o Postgres com a versão e as extensões do snapshot. Confira os papéis globais do `cluster.sql.gz` e os papéis já criados pela imagem antes de importar. Selecione um único caminho de restauração de dados para evitar reaplicar o mesmo conteúdo. Para o dump customizado, valide primeiro em um banco descartável com `pg_restore --exit-on-error` e registre a referência recuperada. Confira o histórico de migrations antes de aplicar as migrations de um release posterior.
4. Restaure o Storage no volume exclusivo correspondente ao catálogo e ao `storage-layout.json`. Preserve os atributos estendidos registrados pelo backup. Confira os arquivos privados e seus metadados com `backup-verify.py` no destino descartável. O verificador atual exige a árvore privada de backup, o contêiner e o nome de banco temporário definidos em [backup.sh](../../deploy/backup.sh). Uma topologia com outros nomes precisa da adaptação correspondente e do mesmo ensaio. [Storage local do Supabase](https://supabase.com/docs/guides/self-hosting/docker#configuring-s3-storage)
5. Inicie as dependências e confira Auth, REST, Storage e worker. Confira `/api/ready`, login, isolamento entre unidades, documento privado e fluxo de visão com dados sintéticos. Os ambientes do app e do worker devem usar o mesmo token. Valide a aplicação contra o banco restaurado e os hosts do destino conforme [homologação](../release/homologacao.md).
6. Confira os nomes dos serviços e os caminhos fixos de [cron.sh](../../deploy/cron.sh) e [backup.sh](../../deploy/backup.sh) antes de habilitar o agendamento dedicado. Faça um backup do novo host e repita a verificação de restauração. Ative tráfego, cron, canais de mensagens e integrações somente após a autorização de recuperação e a aprovação das verificações correspondentes.
7. Guarde o snapshot de origem, as imagens verificadas e o ambiente anterior durante a conferência. Se o novo destino falhar, mantenha o tráfego isolado, registre a falha e preserve as cópias para nova tentativa.

## Evidência e metas

Seis testes locais com fixtures cobriram duas preparações iguais, campos ausentes, token divergente, Compose ausente, tag ausente, checksum incorreto, edição inesperada no destino e falha simulada de cópia sem destino parcial. Os seis testes passaram em Windows e, em 28/11/2026 às 03h55 de Brasília, em Linux com Python 3.12. A repetição em Linux também confirmou as permissões 0700 do diretório e do script de cron e 0600 do arquivo de ambiente. A inicialização da composição, a restauração Docker do Supabase e a ativação do cron e do backup aguardam um ensaio integrado em host dedicado.

O repositório guarda o Compose do worker. O Compose efetivo do app e do Supabase, os arquivos auxiliares, as alterações de Auth, as redes do Easypanel e as configurações de proxy vêm do snapshot autorizado. O pacote de imagem Linux e o `vision.env` precisam de insumos separados. A ativação automatizada depende da conferência e do ensaio desses insumos no host de destino.

A proposta de D17 permanece em **RPO de até 24 h** e **RTO de até 4 h**. No ensaio, registre a diferença entre o ponto recuperado e o início do incidente simulado, e o tempo da declaração até a liberação validada. As metas aguardam aprovação e medição ponta a ponta.
