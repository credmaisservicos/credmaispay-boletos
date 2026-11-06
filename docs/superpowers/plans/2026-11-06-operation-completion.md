# Conclusão dos módulos operacionais — plano

> **For agentic workers:** usar execução por tarefas e revisão independente; módulos com ownership separado. Não pedir aprovações já concedidas.

**Goal:** corrigir os defeitos e concluir os fluxos do relatório de módulos, mantendo dependências externas explícitas.

**Architecture:** reutilizar ações, componentes, autenticação e RPCs existentes. Alterações de integridade entram em migrations aditivas com RLS, bloqueios e auditoria. Integrações externas só são declaradas prontas com evidência real.

**Tech Stack:** Next.js 16.4.3, React 19, Supabase/Postgres auto-hospedado, TypeScript.

**Spec:** relatório aprovado em `C:/Users/lopes/OneDrive/Desktop/sistema boletos/.superpowers/module-audit-20261106/RELATORIO.md`.

## Restrições

- Preservar o tema claro e cores atuais, autenticação nativa, centavos inteiros e isolamento por loja.
- Verificar perfil/capacidade em página, ação e SQL; chave de serviço apenas após autorização.
- Não inventar credenciais, identificação empresarial, política de retenção ou API bancária.
- Não enviar mensagens ou movimentar dinheiro real durante validação. Não adicionar nem executar suítes de testes sem pedido; usar lint, tipos, build, revisão, prévia e conferências de schema/permissões autorizadas na publicação.
- Não alterar dependências nem construir no VPS. Publicar automaticamente após validação, com backup, artefato do commit e rollback.
- Segredos nunca em saída de ferramentas, documentação, Git ou código cliente.

## Referências e decisões de interface

Refero remoto indisponível por assinatura (`NO_SUBSCRIPTION`). Referências usadas: craft-details.md e copywriting.md da skill Refero; Apple HIG Feedback, Entering Data e Managing Accounts; interface atual do produto como alvo principal autorizado.

- Preservar componentes `ActionMenu`, `ConfirmAction`, `PendingSubmit` e classes existentes; tocar alvos de 44 px e espaçamento de 12–20 px.
- Formulários de contatos em etapas explícitas: informar, verificar, concluir. Nunca informar sucesso antes de comprovar a operação.
- Rotinas mostram pendência, falha e resultado desconhecido separadamente; ações irreversíveis exigem motivo e confirmação.
- Pesquisa/paginação em URL, estados vazios e de erro honestos; cabeçalho e botão principal permanecem consistentes com o produto.
- Fontes: https://developer.apple.com/design/human-interface-guidelines/feedback ; https://developer.apple.com/design/human-interface-guidelines/entering-data ; https://developer.apple.com/design/human-interface-guidelines/managing-accounts .

## Pontos prioritários de revisão

1. Pix renovado não perde vínculo com pagamento antigo; repetição não duplica baixa/repasse.
2. Resultado de entrega desconhecido não vira reenvio cego; ausência de CPF não pode ser deduzida pelas respostas de login.
3. Contato novo só passa a autenticar após verificação; recuperação administrativa exige motivo e vínculo auditado.
4. Retenção não apaga caso ativo, evidência pendente ou documento ainda protegido. Sem prazo aprovado, exclusão automática fica desligada.
5. Backup restaurado deve incluir funções privadas, identidades, permissões e arquivos; falha não pode virar sucesso por contar tabelas.

## Tarefa 1 — financeiro (agente)

Ownership: `src/lib/bank/installment-charge.ts`, webhook bancário e arquivos novos de conciliação; `src/app/operador/conciliacao/page.tsx`; migration **202611060123_payment_completion.sql**. Não tocar actions financeiras compartilhadas de outro trabalho sem necessidade.

- [x] Corrigir reutilização até expiração e concorrência da vinculação.
- [x] Persistir histórico de cobranças e reconhecer confirmações tardias, com auditoria e idempotência.
- [x] Acrescentar resolução assistida de exceção: vínculo/reprocessamento comprovados e registro de tratamento externo com motivo/evidência; não inventar API de devolução nem tratar anotação como dinheiro movido.
- [x] Revisar todas as variantes de Pix/baixa afetadas, permissões e situações concorrentes; produzir relatório.

## Tarefa 2 — mensagens e login (agente)

Ownership: login-code/link endpoints e UI `src/app/cliente/login-flow.tsx`; `src/lib/messages/*`; cron de notificações; migration **202611060124_delivery_completion.sql** e helpers novos. Não editar segurança/contatos do cliente da tarefa 3.

- [x] Tratar disponibilidade/entrega no login com resposta que preserve não enumeração.
- [x] Corrigir reservas de promessas, contratos e relatórios: confirmação, falha recuperável e resultado desconhecido.
- [x] Acrescentar recuperação visível apropriada ao operador, sem quebrar jobs antigos ou repetir envios incertos.
- [x] Documentar limites dos provedores e realizar revisão de locks, repetição e dados pessoais.

## Tarefa 3 — contatos do cliente (agente)

Ownership: componentes/rotas novos de troca/recuperação de contato, `src/app/cliente/(app)/seguranca/page.tsx`, componentes de cadastro de cliente se necessário; migration **202611060125_customer_contact_verification.sql**. Não editar login-flow nem lib/messages/welcome.ts (tarefa 2).

- [x] Permitir troca verificada de telefone/e-mail pelo cliente autenticado, sem mudança silenciosa de identidade.
- [x] Recuperação assistida pelo administrador com motivo e confirmação do novo contato; histórico e invalidação de sessões/credenciais conforme o risco.
- [x] Limitar validade/tentativas/reenvios, proteger hashes e validar posse do CPF/loja em cada camada.
- [x] Revisar caminhos legados de alteração de contato; comunicar dependência compartilhada ao coordenador antes de editar ownership alheio.

## Tarefa 4 — atendimento e operação (coordenador)

Ownership: suporte/atendimentos (paginação/busca), saúde, backup/deploy e configurações; migration **202611060126_support_pagination.sql**. Após concluir financeiro, o mesmo implementador assume retenção em arquivos próprios e migration **202611060127_document_retention.sql**; relatórios e revisão permanecem separados.

- [x] Paginar filas e mensagens, manter recentes acessíveis e filtros estáveis.
- [x] Corrigir falso alerta da rotina de saúde.
- [x] Corrigir backup/restauração e incluir Storage/configuração em rotina recuperável, com falha explícita.
- [x] Política de retenção configurável, desligada até definição de prazo, com revisão/remoção autorizadas e tratamento de Storage.
- [x] Consultar configuração existente do projeto sem expor segredos; preparar banco e WhatsApp e solicitar somente informações externas ausentes.
- [ ] Preencher identificação somente com dados oficiais fornecidos/confirmados; não alterar MFA/aprovação automática sem decisão específica.

## Tarefa 5 — integração e publicação

- [x] Revisão cruzada independente, correções e lint/tipos/build do snapshot final.
- [x] Prévia desktop/celular, schema e permissões em cópia isolada com proprietários originais.
- [ ] Sincronizar main, CI do commit exato, backup anterior e migrations em transação.
- [ ] Publicar artefato exato sem build no VPS, atualizar scripts recorrentes do projeto e verificar saúde.
- [ ] Registrar entregas e dependências externas pendentes, sem declarar homologação ou entrega real não executadas.

## Situação antes da publicação

Implementação, revisões independentes, lint, tipos, build local, prévia e schema isolado concluídos. O build local avisou sobre arquivos fora de tracing root devido à junction de node_modules; o artefato de produção deve passar pelo build Linux limpo da CI.

O usuário confirmou que ainda não possui credenciais bancárias nem destino externo de backup. Identificação oficial da empresa, reconexão do WhatsApp e prazos de retenção permanecem dependências externas. Os prazos estão NULL e nenhum lote de remoção foi autorizado. MFA e aprovação automática existentes foram preservados.

Backup ampliado validado em diretório privado: dump completo, restauração de todas as tabelas, arquivos e metadados do Storage, configuração Supabase e rotas do projeto. A restauração de roles em cluster totalmente vazio não foi exercitada.

A publicação e a conferência final ficam registradas no recibo privado do mesmo commit após CI, backup anterior e deploy.
