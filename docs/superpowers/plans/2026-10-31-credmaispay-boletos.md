# CredMaisPay Boletos — Plano de Construção

> **Para execução por agente:** usar `superpowers:executing-plans` e implementar as tarefas em ordem, mantendo decisões e limites deste plano.

**Objetivo:** construir um portal multi-loja em que a loja envia uma venda parcelada para análise humana, o operador decide e a loja acompanha cobranças e boletos.

**Arquitetura:** aplicação web Next.js/TypeScript no subdomínio `boletos.credmaispay.com.br`. Supabase auto-hospedado no VPS fornece Auth, Postgres e Storage. RLS e autorização no servidor separam lojas. Integrações externas ficam no servidor; um processo de tarefas agendadas emite/envia cobranças e repete tentativas com idempotência. Backups e atualização do Supabase no VPS são responsabilidades da operação e precisam ser preparados antes de produção.

**Stack:** Next.js (App Router), TypeScript, Supabase self-hosted (Auth/Postgres/Storage), Resend, Evolution API. Provedor de emissão/retorno de boletos pendente. Sem credenciais reais no repositório.

**Especificação:** [PRODUCT.md](../../PRODUCT.md)

## Restrições globais

- Manter a decisão de crédito manual pelo operador.
- Toda linha/documento comercial deve ter vínculo com a loja; RLS aplica isolamento também via API.
- Documentos são privados; links temporários e acesso autenticado.
- Segredos de Supabase, Resend, Evolution e cobrança somente no servidor.
- Não emitir cobrança real até escolher o provedor de boletos e configurar credenciais.
- Não consultar Serasa até contratar produto empresarial e aprovar escopo/custo.
- Não publicar, migrar banco de produção ou configurar serviços externos sem acesso e instruções correspondentes.
- Não iniciar Docker durante o desenvolvimento local; Supabase auto-hospedado requer containers no VPS de destino.

## Foco de revisão

1. Usuário de uma loja tentando ler ou acessar arquivo de outra loja: negar em RLS, Storage e servidor.
2. Operador e loja submetendo ações simultâneas: manter decisão e venda consistentes.
3. Webhook forjado/repetido ou tentativa de mensagem repetida: rejeitar evento sem autenticação e não criar boleto nem envio duplicado.
4. Envio parcial/inválido de documentos: manter rascunho e apontar exatamente o que falta.
5. Token expirado, webhook sem autenticação ou provedor indisponível: não mostrar falso aprovado/pago/enviado; rejeitar o evento inválido e permitir retomar com segurança.

---

## Modelo funcional

### Papéis

- `store_user`: acessa somente dados da loja à qual pertence.
- `operator`: acessa e analisa solicitações de todas as lojas.
- Gestão de criação/desativação de lojas e contas administrativas fica restrita ao operador com permissão de gestão.

### Estados

Solicitação: `rascunho` → `aguardando_analise` → `em_analise` → `aguardando_informacao` → `aprovada` ou `recusada`; após aprovação, `venda_concluida` ou `cancelada`.

Parcela: `programada` → `boleto_emitido` → `enviado` → `pago`; exceções `atrasado` e `falha`. Uma resposta de provedor só altera estado após validação do webhook e vínculo com o boleto/solicitação.

### Entidades principais

`stores`, `profiles`, `store_members`, `customers`, `applications`, `application_documents`, `decisions`, `sales`, `installments`, `provider_events`, `notification_jobs`, `audit_events`.

O esquema começa mínimo; dinheiro é persistido em centavos (inteiro), datas em formato de data/hora consistente e cada entidade de loja carrega `store_id`. Documento fica no Storage privado; Postgres guarda caminho/tipo/metadados necessários, não o binário.

## Direção de interface

- **Referências do usuário:** logo CredMaisPay e imagem do workspace compartilhada em 2026-10-31.
- **Preservar da imagem:** canvas cinza-claro, bastante espaço, cartões brancos arredondados, navegação escura compacta, métricas grandes, filtros em chips, um destaque verde-lima concentrado e painel lateral escuro para contexto/documentos.
- **Adaptar à marca:** azul/ciano do logo na marca e nos botões de ação principais. Verde-lima apenas para foco/seleção e urgência visual; estados semânticos (aprovado, recusado, pendente) continuam identificáveis por texto/ícone além da cor.
- **Aplicação:** fila do operador com tempo de espera visível e filtros por status; detalhe lateral com documentos e ações; formulário da loja em etapas curtas e estado de envio persistente.
- **Não usar:** gradientes/glows como decoração geral, cor como único indicador, dados reais de cliente em telas de demonstração.
- Pesquisa ao vivo Refero não estava acessível nesta sessão; a referência visual fornecida pelo usuário é a fonte primária desta direção.

---

## Tarefas de implementação

### Tarefa 1 — Fundação e sistema visual

**Arquivos:** scaffold Next.js; `PRODUCT.md`; `docs/architecture.md`; `docs/design.md`; `docs/setup.md`; `src/app/layout.tsx`; `src/app/globals.css`; `src/app/page.tsx`; `public/brand/`.

**Entrega:** app executável sem credenciais, login visual, layout responsivo base e tokens de marca; `page.tsx` não simula acesso nem apresenta dados de cliente real.

**Verificação:** executar lint, typecheck e build sem `.env.local`; revisar contraste e larguras desktop/mobile.

### Tarefa 2 — Autenticação e isolamento por loja

**Arquivos:** `supabase/migrations/`; `supabase/tests/`; `src/lib/supabase/`; `src/lib/auth/`; rotas protegidas `src/app/(loja)/` e `src/app/(operador)/`.

**Entrega:** login/logout, perfil e papel validados no servidor, membros vinculados à loja, RLS por entidade e bucket privado. Operador autorizado tem visão transversal; loja nunca escolhe livremente `store_id`.

**Verificação:** checar permissão positiva e negativa para duas lojas distintas nos dados e arquivos; confirmar que segredo administrativo não chega ao bundle do navegador.

### Tarefa 3 — Ficha da loja e envio de solicitação

**Arquivos:** `src/app/(loja)/solicitacoes/`; `src/features/applications/`; `src/features/documents/`; migração e políticas de Storage correspondentes.

**Entrega:** formulário curto para cliente, contatos, renda, proposta e documentos; salvar rascunho; validar documentos/campos requeridos; enviar e exibir protocolo/status; anexar complemento sem duplicar solicitação.

**Verificação:** percorrer rascunho, envio completo e pendência; confirmar upload privado e recuperação após recarregar a tela.

### Tarefa 4 — Fila e decisão do operador

**Arquivos:** `src/app/(operador)/fila/`; `src/app/(operador)/solicitacoes/[id]/`; `src/features/review/`; ações de servidor e migrações de decisão/histórico.

**Entrega:** fila ordenada por chegada/espera, filtros, detalhe com ficha e documentos; ações aprovar, recusar ou pedir informação; justificativa, validade e condições autorizadas registradas; atualização em tempo real visível na loja; auditoria de acesso e decisão.

**Verificação:** cada transição de estado permitida; ação duplicada/conflitante não sobrescreve silenciosamente a decisão; eventos indicam autor e data.

### Tarefa 5 — Venda, parcelas, boleto e mensagens

**Arquivos:** `src/features/billing/`; `src/features/notifications/`; `src/workers/`; `src/app/api/webhooks/`; migrações de venda, parcela, job e evento.

**Entrega:** só após a loja registrar a venda aprovada, criar parcelas; integração com provedor escolhido para emitir e consultar boleto; agendar envio por Resend e Evolution API; fila persistente, retentativa e idempotência; enviar apenas o boleto (não documentos de identidade/extratos); atualizar status por webhook autenticado e validado.

**Bloqueios externos:** selecionar banco/provedor de boleto; fornecer credenciais; configurar remetente Resend verificado e instância Evolution autorizada. Sem esses itens, entregar apenas configuração e estados pendentes, sem afirmar emissão/envio real.

**Verificação:** provar emissão/envio unitário, retentativa após falha, rejeição de webhook sem autenticação e tratamento de webhook duplicado sem cobrança/mensagem duplicada.

### Tarefa 6 — Serasa, operação e publicação no VPS

**Arquivos:** integração de crédito sob `src/features/credit-check/`; `docs/setup.md`; configuração de proxy/serviço em pasta de deploy definida após conhecer o VPS.

**Entrega:** chamada a endpoint/produto empresarial contratado, resumo de consulta com data e trilha de auditoria; documentação de backup/restore, TLS, env vars e monitoramento antes de publicar em `boletos.credmaispay.com.br`.

**Bloqueios externos:** contrato/credenciais Serasa; acesso e especificação do VPS; DNS/TLS; decisão de retenção de documentos. Não usar automação do site pessoal gratuito da Serasa.

**Verificação:** testar consulta apenas no ambiente de homologação; validar isolamento, HTTPS, restore e envio controlado antes de tráfego real.

## Decisões necessárias antes das tarefas dependentes

- Banco/PSP para emissão e confirmação dos boletos.
- Especificações e acesso do VPS: CPU, RAM, SSD, Linux, domínio do Supabase/Evolution, reverse proxy e backup externo.
- Contas/tokens Resend e Evolution API; DNS e número WhatsApp de produção.
- Política de retenção/exclusão de documentos, aviso ao cliente e base legal para coleta/consulta.
- Confirmar se cada loja é uma unidade isolada ou se haverá grupos com várias unidades.

## Fontes técnicas consultadas (2026-10-31)

- [Next.js — instalação](https://nextjs.org/docs/app/getting-started/installation)
- [Supabase — auto-hospedagem](https://supabase.com/docs/guides/self-hosting)
- [Supabase — Supabase auto-hospedado com Docker](https://supabase.com/docs/guides/self-hosting/docker)
- [Supabase — SSR com Next.js](https://supabase.com/docs/guides/auth/server-side/nextjs)
- [Supabase — RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Supabase Storage — controle de acesso](https://supabase.com/docs/guides/storage/security/access-control)
- [Resend — envio de e-mail com Next.js](https://resend.com/docs/send-with-nextjs)
- [Evolution API — repositório e opções Baileys/WhatsApp Cloud API](https://github.com/evolution-foundation/evolution-api)
- [Evolution API — configuração de webhooks](https://github.com/evolution-foundation/docs-evolution/blob/main/docs/02-Configuration/Webhooks.md)

## Handoff

O usuário aprovou a implementação. O scaffold e a base principal estão feitos; veja o README e `docs/SETUP.md` para ligar as contas e preparar produção.

### Entrega inicial de carne e cadastro da loja

- Implementado: perfil comercial da loja com logo, razao social, CNPJ, contato e endereco; estes dados aparecem no carne da venda.
- Implementado: visualizacao autenticada do carne com parcelas, vencimentos, boleto/linha digitavel cadastrados e opcao de imprimir ou salvar PDF.
- Pendente: emissao automatica, portal publico do cliente, assinatura digital e baixa/concilia??o pelo provedor.

## Status de implementação

- Feitos: autenticação/convites, administração de lojas, isolamento RLS, documentos privados, ficha, fila, decisão manual, percentual padrão, notificações persistentes/Realtime, parcelas e worker Resend/Evolution.
- Parcial: boletos são registrados manualmente até escolher o banco/provedor; confirmação de pagamento e conciliação ficam pendentes.
- Pendente externo: credenciais Supabase/Resend/Evolution, SMTP Auth, Serasa empresarial se contratado, DNS/TLS e VPS especificado.
- Nenhuma migration remota, publicação ou deploy foi executado.

---

## Adendo — modalidades mensal, semanal e quinzenal

**Decisão do usuário:** a loja escolhe mensal (12,99%), semanal (9,99%) ou quinzenal (8,99%). A taxa incide em cada parcela sobre o valor cheio aprovado. A entrada reduz apenas o principal dividido; não reduz a base do acréscimo. Exemplo confirmado: R$ 1.000 em 10 parcelas mensais, sem entrada, resulta em R$ 229,90 por parcela e R$ 2.299,00 no total parcelado.

**Direção visual:** manter o formulário existente e a referência de painel já aprovada pelo usuário (canvas cinza-claro, superfícies brancas, hierarquia curta, sem modal). A pesquisa Refero foi tentada; o serviço respondeu `NO_SUBSCRIPTION`, então a referência do usuário e `PRODUCT.md` permanecem como fonte de design.

### Tarefa 7 — Modalidade, taxa por parcela e vencimentos

**Arquivos:** `src/lib/billing/payment-terms.ts`; `src/lib/demo/workflow.ts`; `src/components/application-form.tsx`; `src/components/decision-form.tsx`; páginas de nova solicitação, fila, detalhes, política do operador e carnê; `src/app/actions/applications.ts`; migration `supabase/migrations/202610310003_payment_frequencies.sql`; `tests/demo-workflow.test.mjs`; `PRODUCT.md`; `docs/SETUP.md`.

**Interfaces:** frequência `monthly | weekly | fortnightly`; taxas padrão `1299 | 999 | 899` basis points. `calculateInstallmentTerms({ saleAmountCents, entryCents, count, rateBps })` retorna acréscimo unitário, total parcelado e maior valor de parcela. O valor total é `(saleAmountCents - entryCents) + count × round(saleAmountCents × rateBps / 10000)`. A divisão do principal distribui centavos entre parcelas sem alterar a soma. Vencimentos mensais preservam o dia com ajuste para o último dia do mês; semanais somam 7 dias; quinzenais somam 15 dias.

**Compatibilidade de dados:** a migration adiciona as frequências nas propostas, decisões e vendas e os três percentuais em `platform_settings`. Registros históricos permanecem no cálculo antigo com `pricing_version = 0`; novas aprovações usam `pricing_version = 1`. Nada é aplicado remotamente.

- [ ] Escrever testes vermelhos para mensal R$ 1.000/10 × R$ 229,90; taxa semanal/quinzenal; entrada sem reduzir a base da taxa; centavos e os três calendários.
- [ ] Implementar helper monetário compartilhado e fazer o demo aprovar e gerar parcelas pela frequência escolhida; rodar `pnpm test`.
- [ ] Criar migration aditiva com taxas padrão, coluna e versão do cálculo, backfill mensal para registros existentes, RPC de configuração protegida por operador, RLS de leitura dos percentuais e `review_application`/`complete_sale` atualizados.
- [ ] Atualizar ficha da loja para escolher frequência e exibir estimativa calculada no servidor/navegador; validar novamente taxa e valor no Server Action.
- [ ] Atualizar painel do operador para sugerir a taxa da frequência, permitir ajuste humano e mostrar total antes da decisão.
- [ ] Persistir a frequência na decisão e venda; gerar datas de vencimento correspondentes e manter notificações agendadas no vencimento de cada parcela.
- [ ] Mostrar modalidade, taxa e total no detalhe, painel de cobranças e carnê; atualizar `PRODUCT.md` e `docs/SETUP.md`.
- [ ] Verificar `pnpm test`, `pnpm lint`, `pnpm typecheck` e `pnpm build`; não executar a migration em banco remoto.
