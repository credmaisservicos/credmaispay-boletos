# Configurações do dono — conclusão

> Execução: aplicar as etapas abaixo e revisar o conjunto antes da publicação já autorizada.

**Objetivo:** disponibilizar limites de parcelamento, diagnóstico de configuração das integrações e consulta das políticas de documentos; centralizar os acessos operacionais existentes.

**Arquitetura:** páginas de servidor sob `/operador/configuracoes`, com permissão de administrador em cada rota. Parcelamento usa `set_installment_limits`, já existente. Integrações mostram apenas estados seguros, sem chamadas externas. Documentos consultam as políticas existentes, sem criar novos prazos.

**Stack:** Next.js 16.4, React 19, TypeScript, Supabase existente.

## Restrições e revisão

- Preservar cores, tema claro, formulários e autenticação existentes.
- Não criar migrations, dependências ou novos testes; validar com lint, tipos, build, inspeção de interface e revisão independente.
- Conferir autorização em página e ação; não expor segredos nem afirmar conexão validada pela simples presença de configuração.
- Campos vazios de segmento herdam o padrão; preservar segmentos antigos desconhecidos ao salvar.
- Falhas de leitura bloqueiam edição; retenção ainda indefinida aparece como pendência.

## Etapas

- [x] Criar `parcelamento/page.tsx` e ação dedicada: padrão e exceções de segmentos, inteiros de 1 a 48, RPC existente, histórico e invalidação das telas afetadas.
- [x] Criar `integracoes/page.tsx`: prontidão da configuração de banco, bureau, e-mail, WhatsApp e IA; links para ferramentas existentes.
- [x] Criar `documentos/page.tsx`: retenção existente, acesso privado, descarte e pendências reais; links para LGPD e saúde.
- [x] Ampliar `sections.ts` e criar `gestao/page.tsx` com acessos para fila, fechamento, mensagens, equipe, conta e saúde. Atualizar dados fictícios de pré-visualização.
- [x] Revisar segurança, conteúdo, responsividade e erros; executar lint, tipos e build. Revisão independente sem suíte de testes.
- [ ] Sincronizar `origin/main`, publicar commit, aguardar imagem do CI, implantar artefato do mesmo commit com rollback e conferir saúde e HTTP.
