# Cópia criptografada fora do servidor

O backup diário conserva a cópia local validada. Quando `BACKUP_OFFSITE_DEST` estiver configurado, `backup.sh` envia uma segunda cópia criptografada por OpenPGP para um host externo com chave SSH verificada. A conta de destino grava somente no diretório reservado do projeto. O destinatário recebe um arquivo cujo nome inclui o SHA-256 verificado na chegada. A retenção conserva a cópia mais recente de cada um dos últimos sete dias, quatro semanas ISO e doze meses com backup disponível. Os arquivos de uma mesma data podem atender a mais de um período. [GnuPG](https://gnupg.org/documentation/manuals/gnupg/Operational-GPG-Commands.html).

## Configuração autorizada

1. Defina e aprove o destino fora do servidor da aplicação. Use Python 3.9 ou posterior nos dois hosts, SSH no destino e GnuPG e `tar` na origem. Instale `deploy/backup-offsite.py` ao lado de `backup.sh` na origem. A conta de backup precisa escrever no diretório canônico indicado. O script cria nele a pasta `crediario-encrypted-v1`.
2. Registre a chave de host SSH por um canal autenticado. Confirme que a conta escreve apenas na área aprovada. O transporte falha se a chave SSH esperada estiver ausente ou mudar.
3. Valide a impressão digital completa da chave pública de recuperação. Importe a chave pública para um diretório com modo `0700` dedicado ao backup e informe os três valores conforme `deploy/backup.env.example`. A chave privada de recuperação fica no cofre separado, sob responsabilidade definida, fora dos dois hosts.
4. Faça o primeiro envio autorizado com cópia sintética. Confira a existência do arquivo, o SHA-256 contido no nome e a recuperação pelo responsável. Um erro no envio é registrado e o snapshot local já validado permanece disponível.

## Conferência e recuperação isoladas

1. Copie o arquivo da data aprovada para armazenamento temporário protegido. Compare o SHA-256 calculado com o valor do nome. Se divergir, obtenha outra cópia antes de seguir.
2. No ambiente isolado, abra o arquivo com o GnuPG e a chave privada autorizada. Liste o `tar` e extraia para um diretório vazio. Confira `COMPLETE` e rode `sha256sum -c SHA256SUMS` na pasta extraída.
3. Faça a restauração do banco para destino descartável, ajustando o catálogo e a versão conforme o release. Use `backup-verify.py` para conferir conteúdo e valide o conjunto de arquivos do Storage antes de executar as jornadas. Registre início, fim, cópia escolhida, contagens conferidas e resultado. [Roteiro de homologação](../release/homologacao.md).
4. Retire os temporários que contêm dados e desative o acesso à chave quando terminar. Preserve no registro só o SHA, o período, o tempo medido e as evidências aprovadas.
