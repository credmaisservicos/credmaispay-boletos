# Publicação 86e52bb71d21

## Fila de fichas da Rua

- Abra a nova ficha com sessão válida antes de perder a conexão. A fila aceita até 15 fichas por 48 horas e protege a cópia com criptografia vinculada à conta. Quando a conexão voltar, o agente pode enviar cada pendência e abrir o recibo em outra aba.
- O navegador local recuperou o protocolo após a interrupção da primeira resposta e corrigiu um CPF inválido sem trocar o identificador. Em homologação, com login e segundo fator reais, duas fichas guardadas sem conexão sobreviveram ao recarregamento. O envio preservou um terceiro rascunho e mostrou dois recibos com links de fotos. A limpeza confirmou zero fichas, sessões de upload, sessões de login e lojas de teste ativas.
- A migration `202611280490` restringe a reserva da confirmação ao agente dono da ficha. Reenvios recuperam o protocolo e a reserva impede uma segunda tentativa automática de notificação. Uma interrupção entre a reserva e a chamada ao provedor pode deixar o aviso sem envio.
- Passaram lint, tipos, build e 1.770 testes Node. No Postgres descartável, a primeira rodada passou em 249 arquivos e encontrou a diferença de origem da ficha. Com o valor corrigido, o arquivo de idempotência passou na execução focada e na repetição da suíte. A execução completa da revisão final continuou após a verificação de publicação.

## Versões e saúde

- O GitHub confirmou `main` e `release-86e52bb71d21` no commit `86e52bb71d2141f6f66f9265f6e34d093623c065`. A imagem `sha256:cddffa3026f4e277e5d5cd752c2bb629daffa0dfa9d792a0ae8ec39b6c50f7ec` entrou em homologação às 05h24m09s e em produção às 05h25m45s de Brasília. O artefato tem SHA-256 `7aaf3a68fe2c2b93756f6c4bf1a9685ae6ebcba17106dd0fecbf1bda52c4023a`.
- As duas instâncias responderam `{"ready":true}` e registraram 203 recibos de migrations. A última é `202611280490`, com SHA-256 `82990ba3e5158d96960ce855dcb754b42ef154bfde467c65eae4b321a57d2f0f`. As rotinas foram retomadas. Os painéis públicos retornaram 503 de manutenção e a API retornou 401 sem credenciais.
- O backup de homologação tem SHA-256 `84728567610eb598266437bef653a03efc395900e5829286488d96cb167c217d`. O de produção tem SHA-256 `bccb45e0918b12b011de9b7aaba67994f8e06f055eb7dbd9ea778f0d0632520c`. A restauração da tag de rollback confirmou a imagem anterior `sha256:5d29b73ea3ee781414089b1d6396f3651f840c8249fefd3b0af498b27e300401`.
