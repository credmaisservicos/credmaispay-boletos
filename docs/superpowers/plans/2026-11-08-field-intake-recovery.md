# Recuperação do envio de fichas da equipe de rua

**Objetivo:** impedir que falhas de leitura ou envio interrompam o atendimento sem orientação e sem preservar os dados digitados.

**Escopo:** `src/app/rua/nova/page.tsx`, `src/app/rua/nova/field-form.tsx`, `src/app/actions/field.ts` e regressões no harness existente. Sem migration, dependência nova, mudança de taxa ou de decisão de crédito.

## Contratos

- Falha ou resposta inválida de `field_store_list` não equivale a lista vazia: não exibir formulário inutilizável, oferecer recuperação.
- Lista válida sem lojas tem estado vazio próprio e retorno ao painel.
- Confirmação de envio incompleta não deve virar uma nova ficha vazia. Parâmetros repetidos não valem como confirmação.
- Links de fotos usam o host da loja configurado quando presente; parâmetros de confirmação são normalizados.
- Resposta nula ou inválida e falha de transporte no envio retornam erro recuperável com os valores preenchidos. Nenhum aviso externo é enviado sem ID válido.
- Resultado de envio incerto deve orientar conferir as fichas no painel antes de repetir. Não declarar idempotência que o fluxo atual não oferece.
- Mensagens de erro aceitam apenas chaves próprias; preservar erros específicos, autenticação e consentimento.

## Referências e decisões de interface

Fluxo direto Refero, com alvo no sistema existente. Referência dominante: cartões, avisos e botões `capp` da equipe de rua. Referência funcional: `ErrorNote`/`RetryButton` e o bloqueio de formulário após falha de leitura em `src/app/loja/solicitacoes/nova/page.tsx`. Referência de texto: guia Refero `references/copywriting.md`, seção de erros (o que aconteceu e próximo passo). Reutilizar componentes e classes, sem redesenho, imagens ou CSS novo.

## Execução

- [x] Reproduzir com página/ação reais e I/O isolado: lojas indisponíveis, retorno nulo, confirmação incompleta e erro herdado.
- [x] Corrigir estados de leitura, normalizar confirmação e preservar origem configurada do link de fotos.
- [x] Proteger retorno de envio e preservar valores em falha; orientar consulta ao painel em resultado incerto.
- [x] Validar casos de sucesso, papéis, consentimento e mensagens existentes: 18 regressões novas, 98 testes totais, lint e tipos aprovados; revisão independente sem bloqueadores.
- [ ] Sincronizar main; CI/build Linux; artefato do mesmo commit, rollback e saúde.

## Limites

Sem WSL ou Docker local. Sem envio real de mensagens, gravações de QA ou movimentação financeira em produção. Loja real e documentos locais anteriores preservados. O fechamento efetivo da publicação será registrado no recibo privado após o commit.
## Decisão de recuperação

O link para conferir fichas após envio incerto faz navegação completa. O Router Cache de 30 segundos não deve esconder uma ficha que pode ter sido gravada. Erros desconhecidos recebem a mesma orientação e CTA; erros específicos mantêm seu texto. Evidências e recibo pós-publicação: .superpowers/field-intake-recovery-20261108/.
