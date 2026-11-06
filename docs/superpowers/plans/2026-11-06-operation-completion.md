# ConclusÃ£o dos mÃ³dulos operacionais â€” plano

> **For agentic workers:** usar execuÃ§Ã£o por tarefas e revisÃ£o independente; mÃ³dulos com ownership separado. NÃ£o pedir aprovaÃ§Ãµes jÃ¡ concedidas.

**Goal:** corrigir os defeitos e concluir os fluxos do relatÃ³rio de mÃ³dulos, mantendo dependÃªncias externas explÃ­citas.

**Architecture:** reutilizar aÃ§Ãµes, componentes, autenticaÃ§Ã£o e RPCs existentes. AlteraÃ§Ãµes de integridade entram em migrations aditivas com RLS, bloqueios e auditoria. IntegraÃ§Ãµes externas sÃ³ sÃ£o declaradas prontas com evidÃªncia real.

**Tech Stack:** Next.js 16.4.3, React 19, Supabase/Postgres auto-hospedado, TypeScript.

**Spec:** relatÃ³rio aprovado em `C:/Users/lopes/OneDrive/Desktop/sistema boletos/.superpowers/module-audit-20261106/RELATORIO.md`.

## RestriÃ§Ãµes

- Preservar o tema claro e cores atuais, autenticaÃ§Ã£o nativa, centavos inteiros e isolamento por loja.
- Verificar perfil/capacidade em pÃ¡gina, aÃ§Ã£o e SQL; chave de serviÃ§o apenas apÃ³s autorizaÃ§Ã£o.
- NÃ£o inventar credenciais, identificaÃ§Ã£o empresarial, polÃ­tica de retenÃ§Ã£o ou API bancÃ¡ria.
- NÃ£o enviar mensagens ou movimentar dinheiro real durante validaÃ§Ã£o. NÃ£o adicionar nem executar suÃ­tes de testes sem pedido; usar lint, tipos, build, revisÃ£o, prÃ©via e conferÃªncias de schema/permissÃµes autorizadas na publicaÃ§Ã£o.
- NÃ£o alterar dependÃªncias nem construir no VPS. Publicar automaticamente apÃ³s validaÃ§Ã£o, com backup, artefato do commit e rollback.
- Segredos nunca em saÃ­da de ferramentas, documentaÃ§Ã£o, Git ou cÃ³digo cliente.

## ReferÃªncias e decisÃµes de interface

Refero remoto indisponÃ­vel por assinatura (`NO_SUBSCRIPTION`). ReferÃªncias usadas: craft-details.md e copywriting.md da skill Refero; Apple HIG Feedback, Entering Data e Managing Accounts; interface atual do produto como alvo principal autorizado.

- Preservar componentes `ActionMenu`, `ConfirmAction`, `PendingSubmit` e classes existentes; tocar alvos de 44 px e espaÃ§amento de 12â€“20 px.
- FormulÃ¡rios de contatos em etapas explÃ­citas: informar, verificar, concluir. Nunca informar sucesso antes de comprovar a operaÃ§Ã£o.
- Rotinas mostram pendÃªncia, falha e resultado desconhecido separadamente; aÃ§Ãµes irreversÃ­veis exigem motivo e confirmaÃ§Ã£o.
- Pesquisa/paginaÃ§Ã£o em URL, estados vazios e de erro honestos; cabeÃ§alho e botÃ£o principal permanecem consistentes com o produto.
- Fontes: https://developer.apple.com/design/human-interface-guidelines/feedback ; https://developer.apple.com/design/human-interface-guidelines/entering-data ; https://developer.apple.com/design/human-interface-guidelines/managing-accounts .

## Pontos prioritÃ¡rios de revisÃ£o

1. Pix renovado nÃ£o perde vÃ­nculo com pagamento antigo; repetiÃ§Ã£o nÃ£o duplica baixa/repasse.
2. Resultado de entrega desconhecido nÃ£o vira reenvio cego; ausÃªncia de CPF nÃ£o pode ser deduzida pelas respostas de login.
3. Contato novo sÃ³ passa a autenticar apÃ³s verificaÃ§Ã£o; recuperaÃ§Ã£o administrativa exige motivo e vÃ­nculo auditado.
4. RetenÃ§Ã£o nÃ£o apaga caso ativo, evidÃªncia pendente ou documento ainda protegido. Sem prazo aprovado, exclusÃ£o automÃ¡tica fica desligada.
5. Backup restaurado deve incluir funÃ§Ãµes privadas, identidades, permissÃµes e arquivos; falha nÃ£o pode virar sucesso por contar tabelas.

## Tarefa 1 â€” financeiro (agente)

Ownership: `src/lib/bank/installment-charge.ts`, webhook bancÃ¡rio e arquivos novos de conciliaÃ§Ã£o; `src/app/operador/conciliacao/page.tsx`; migration **202611060123_payment_completion.sql**. NÃ£o tocar actions financeiras compartilhadas de outro trabalho sem necessidade.

- [x] Corrigir reutilizaÃ§Ã£o atÃ© expiraÃ§Ã£o e concorrÃªncia da vinculaÃ§Ã£o.
- [x] Persistir histÃ³rico de cobranÃ§as e reconhecer confirmaÃ§Ãµes tardias, com auditoria e idempotÃªncia.
- [x] Acrescentar resoluÃ§Ã£o assistida de exceÃ§Ã£o: vÃ­nculo/reprocessamento comprovados e registro de tratamento externo com motivo/evidÃªncia; nÃ£o inventar API de devoluÃ§Ã£o nem tratar anotaÃ§Ã£o como dinheiro movido.
- [x] Revisar todas as variantes de Pix/baixa afetadas, permissÃµes e situaÃ§Ãµes concorrentes; produzir relatÃ³rio.

## Tarefa 2 â€” mensagens e login (agente)

Ownership: login-code/link endpoints e UI `src/app/cliente/login-flow.tsx`; `src/lib/messages/*`; cron de notificaÃ§Ãµes; migration **202611060124_delivery_completion.sql** e helpers novos. NÃ£o editar seguranÃ§a/contatos do cliente da tarefa 3.

- [x] Tratar disponibilidade/entrega no login com resposta que preserve nÃ£o enumeraÃ§Ã£o.
- [x] Corrigir reservas de promessas, contratos e relatÃ³rios: confirmaÃ§Ã£o, falha recuperÃ¡vel e resultado desconhecido.
- [x] Acrescentar recuperaÃ§Ã£o visÃ­vel apropriada ao operador, sem quebrar jobs antigos ou repetir envios incertos.
- [x] Documentar limites dos provedores e realizar revisÃ£o de locks, repetiÃ§Ã£o e dados pessoais.

## Tarefa 3 â€” contatos do cliente (agente)

Ownership: componentes/rotas novos de troca/recuperaÃ§Ã£o de contato, `src/app/cliente/(app)/seguranca/page.tsx`, componentes de cadastro de cliente se necessÃ¡rio; migration **202611060125_customer_contact_verification.sql**. NÃ£o editar login-flow nem lib/messages/welcome.ts (tarefa 2).

- [x] Permitir troca verificada de telefone/e-mail pelo cliente autenticado, sem mudanÃ§a silenciosa de identidade.
- [x] RecuperaÃ§Ã£o assistida pelo administrador com motivo e confirmaÃ§Ã£o do novo contato; histÃ³rico e invalidaÃ§Ã£o de sessÃµes/credenciais conforme o risco.
- [x] Limitar validade/tentativas/reenvios, proteger hashes e validar posse do CPF/loja em cada camada.
- [x] Revisar caminhos legados de alteraÃ§Ã£o de contato; comunicar dependÃªncia compartilhada ao coordenador antes de editar ownership alheio.

## Tarefa 4 â€” atendimento e operaÃ§Ã£o (coordenador)

Ownership: suporte/atendimentos (paginaÃ§Ã£o/busca), saÃºde, backup/deploy e configuraÃ§Ãµes; migration **202611060126_support_pagination.sql**. ApÃ³s concluir financeiro, o mesmo implementador assume retenÃ§Ã£o em arquivos prÃ³prios e migration **202611060127_document_retention.sql**; relatÃ³rios e revisÃ£o permanecem separados.

- [x] Paginar filas e mensagens, manter recentes acessÃ­veis e filtros estÃ¡veis.
- [x] Corrigir falso alerta da rotina de saÃºde.
- [x] Corrigir backup/restauraÃ§Ã£o e incluir Storage/configuraÃ§Ã£o em rotina recuperÃ¡vel, com falha explÃ­cita.
- [x] PolÃ­tica de retenÃ§Ã£o configurÃ¡vel, desligada atÃ© definiÃ§Ã£o de prazo, com revisÃ£o/remoÃ§Ã£o autorizadas e tratamento de Storage.
- [x] Consultar configuraÃ§Ã£o existente do projeto sem expor segredos; preparar banco e WhatsApp e solicitar somente informaÃ§Ãµes externas ausentes.
- [ ] Preencher identificaÃ§Ã£o somente com dados oficiais fornecidos/confirmados; nÃ£o alterar MFA/aprovaÃ§Ã£o automÃ¡tica sem decisÃ£o especÃ­fica.

## Tarefa 5 â€” integraÃ§Ã£o e publicaÃ§Ã£o

- [x] RevisÃ£o cruzada independente, correÃ§Ãµes e lint/tipos/build do snapshot final.
- [x] PrÃ©via desktop/celular, schema e permissÃµes em cÃ³pia isolada com proprietÃ¡rios originais.
- [ ] Sincronizar main, CI do commit exato, backup anterior e migrations em transaÃ§Ã£o.
- [ ] Publicar artefato exato sem build no VPS, atualizar scripts recorrentes do projeto e verificar saÃºde.
- [ ] Registrar entregas e dependÃªncias externas pendentes, sem declarar homologaÃ§Ã£o ou entrega real nÃ£o executadas.

## Situação antes da publicação

Implementação, revisões independentes, lint, tipos, build local, prévia e schema isolado concluídos. O build local avisou sobre arquivos fora de tracing root devido à junction de node_modules; o artefato de produção deve passar pelo build Linux limpo da CI.

O usuário confirmou que ainda não possui credenciais bancárias nem destino externo de backup. Identificação oficial da empresa, reconexão do WhatsApp e prazos de retenção permanecem dependências externas. Os prazos estão NULL e nenhum lote de remoção foi autorizado. MFA e aprovação automática existentes foram preservados.

Backup ampliado validado em diretório privado: dump completo, restauração de todas as tabelas, arquivos e metadados do Storage, configuração Supabase e rotas do projeto. A restauração de roles em cluster totalmente vazio não foi exercitada.

A publicação e a conferência final ficam registradas no recibo privado do mesmo commit após CI, backup anterior e deploy.
